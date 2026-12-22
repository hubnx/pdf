import { PdfIncorrectPasswordError } from "../document/pdf-errors.ts";
import type { LoadedPdfDocument } from "../document/pdf-loader.ts";
import { openDialog } from "../shell/dialog.ts";
import { elementMaker } from "../shell/element.ts";
import { words } from "../words.ts";

const text = words.reader.password;

/** Asks until a password opens the PDF, and answers null when the person cancels. The password is kept nowhere. */
export function askPassword({ ownerDocument, fileName, open, signal }: {
  ownerDocument: Document;
  fileName: string;
  open: (password: string) => Promise<LoadedPdfDocument>;
  /** Aborting closes the question, as Cancel does. */
  signal: AbortSignal;
}): Promise<LoadedPdfDocument | null> {
  const element = elementMaker(ownerDocument);
  const field = element("input", { type: "password", autocomplete: "off", required: true, "aria-describedby": "password-problem" });
  const show = element("input", { type: "checkbox" });
  const problem = element("p", { class: "dialog-problem", id: "password-problem", role: "alert" });
  const cancelButton = element("button", { type: "button", class: "button-secondary" }, words.cancel);
  const openButton = element("button", { type: "submit", class: "button-primary" }, text.open);
  const form = element("form", { class: "dialog-form" },
    element("p", {}, text.prompt(fileName)),
    element("label", { class: "dialog-field" }, text.label, field),
    element("label", { class: "dialog-check" }, show, text.show),
    problem,
    element("div", { class: "dialog-actions" }, cancelButton, openButton));

  return new Promise((resolve, reject) => {
    let opened: LoadedPdfDocument | null = null;
    const dialog = openDialog({
      ownerDocument, title: text.title, body: [form],
      onClose: () => { field.value = ""; resolve(opened); },
    });

    // Its close event comes a moment after the dialog has closed.
    const isOpen = () => form.closest("dialog")!.open;

    async function tryPassword(): Promise<void> {
      const password = field.value;
      openButton.disabled = true;
      problem.textContent = "";
      try {
        const document = await open(password);
        if (!isOpen()) return await document.destroy();
        opened = document;
        dialog.close();
      } catch (error) {
        if (!isOpen()) return;
        if (!(error instanceof PdfIncorrectPasswordError)) {
          reject(error);
          dialog.close();
        } else if (field.value === password) {
          // Someone already typing another password would take this for an answer to that one.
          problem.textContent = error.userMessage;
          field.select();
        }
      } finally {
        openButton.disabled = false;
      }
    }

    form.addEventListener("submit", (event) => { event.preventDefault(); void tryPassword(); });
    show.addEventListener("change", () => { field.type = show.checked ? "text" : "password"; });
    cancelButton.addEventListener("click", dialog.close);
    signal.addEventListener("abort", dialog.close, { once: true });
  });
}
