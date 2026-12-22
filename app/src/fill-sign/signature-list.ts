import { openDialog } from "../shell/dialog.ts";
import { elementMaker } from "../shell/element.ts";
import { makeIcon } from "../shell/icons.ts";
import { newSignatureId, type NewSignature, type SavedSignature, type Signatures, type SignatureUse } from "../signature/saved.ts";
import type { NewMark } from "../viewer/marks.ts";
import { words } from "../words.ts";
import { makeInkPicture } from "./ink-picture.ts";
import { askForSignature } from "./signature-dialog.ts";

/** The largest a new one goes on a page, in points: a signature fits a form's line, initials its margin. */
const largest: Record<SignatureUse, { width: number; height: number }> = { signature: { width: 180, height: 40 }, initials: { width: 60, height: 24 } };

function markOf({ use, ink, colour }: SavedSignature): NewMark {
  const { width, height } = largest[use];
  // Its own description can hold the person's name, which the PDF gets as ink only.
  return { kind: "ink", ink, colour, description: words.fillAndSign[use].mark, height: Math.min(height, (width * ink.height) / ink.width) };
}

/** The signatures and initials a person can put on the pages, and the ways to make one. */
export function makeSignatureList({ ownerDocument, signatures, onChoose }: {
  ownerDocument: Document;
  signatures: Signatures;
  onChoose: (choice: { id: string; mark: NewMark; isByKeyboard: boolean }) => void;
}) {
  const element = elementMaker(ownerDocument);
  const text = words.fillAndSign;
  // The ones this device doesn't keep live only as long as this list.
  let unkept: SavedSignature[] = [];
  let placingId: string | undefined;
  const list = element("ul", { class: "signature-list" });
  const notice = element("p", { class: "signature-notice", role: "alert" });

  const buttons = (["signature", "initials"] as const).map((use) => {
    const button = element("button", { type: "button" }, text[use].make);
    button.addEventListener("click", () => askForSignature({ ownerDocument, use, onMade: (made) => { void add(made); } }));
    return button;
  });

  function askToRemove(signature: SavedSignature): void {
    const cancel = element("button", { type: "button", class: "button-secondary" }, words.cancel);
    const remove = element("button", { type: "button", class: "button-primary" }, text.remove);
    const dialog = openDialog({ ownerDocument, title: text.removeTitle(signature.description), body: [element("div", { class: "dialog-actions" }, cancel, remove)] });
    cancel.addEventListener("click", () => dialog.close());
    remove.addEventListener("click", () => { dialog.close(); void takeAway(signature); });
  }
  async function takeAway(signature: SavedSignature): Promise<void> {
    // Choosing the one that waits for its place puts it away.
    if (signature.id === placingId) onChoose({ id: signature.id, mark: markOf(signature), isByKeyboard: false });
    const isKept = !unkept.includes(signature);
    unkept = unkept.filter((other) => other !== signature);
    notice.textContent = isKept && !await signatures.remove(signature.id) ? text.notRemoved : "";
    render();
    // The button that had the keyboard is gone.
    (list.querySelector<HTMLElement>(".signature-choice") ?? buttons[0]!).focus();
  }
  function render(): void {
    const all = [...signatures.list(), ...unkept];
    list.replaceChildren(...all.map((signature) => {
      const { id, description, ink, colour } = signature;
      const use = element("button", { type: "button", class: "signature-choice", "data-id": id, "aria-label": description, title: description, "aria-pressed": String(id === placingId) }, makeInkPicture({ ownerDocument, ink, colour }));
      use.addEventListener("click", (event) => onChoose({ id, mark: markOf(signature), isByKeyboard: event.detail === 0 }));
      const remove = element("button", { type: "button", class: "tool-button", "aria-label": `${text.remove}: ${description}`, title: text.remove }, makeIcon({ ownerDocument, name: "trash" }));
      remove.addEventListener("click", () => askToRemove(signature));
      return element("li", {}, use, remove);
    }));
    list.hidden = all.length === 0;
    // Making the first signature is the main thing to do here; after that, using it is.
    buttons.forEach((button, index) => { button.className = index === 0 && all.length === 0 ? "button-primary" : "button-secondary"; });
  }
  async function add({ signature, keep }: { signature: NewSignature; keep: boolean }): Promise<void> {
    const kept = keep ? await signatures.keep(signature) : null;
    const made = kept ?? { ...signature, id: newSignatureId() };
    if (!kept) unkept.push(made);
    notice.textContent = kept || !keep ? "" : text.notKept;
    render();
    list.querySelector<HTMLElement>(`[data-id="${made.id}"]`)?.focus();
    onChoose({ id: made.id, mark: markOf(made), isByKeyboard: false });
  }

  render();
  return {
    part: element("section", { class: "sign-part" }, element("h2", {}, text.signHeading), list, notice, element("div", { class: "make-buttons" }, ...buttons)),
    /** Shows which one waits for its place. */
    show(id: string | undefined): void {
      placingId = id;
      for (const button of list.querySelectorAll<HTMLElement>("[data-id]")) button.setAttribute("aria-pressed", String(button.dataset.id === id));
    },
  };
}
