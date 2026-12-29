import { openDialog } from "../shell/dialog.ts";
import { elementMaker } from "../shell/element.ts";
import { words } from "../words.ts";

export type CloseAnswer = "keep-working" | "close" | "download";

/** Asks what becomes of changes that aren't in a file yet. Escape keeps working. */
export function askBeforeClosing({ ownerDocument, fileName }: { ownerDocument: Document; fileName: string }): Promise<CloseAnswer> {
  const element = elementMaker(ownerDocument);
  const text = words.reader.close;
  return new Promise((resolve) => {
    let answer: CloseAnswer = "keep-working";
    const choice = (value: CloseAnswer, className: string) => {
      const button = element("button", { type: "button", class: className }, text.choices[value]);
      button.addEventListener("click", () => { answer = value; dialog.close(); });
      return button;
    };
    const dialog = openDialog({
      ownerDocument, title: text.title, onClose: () => resolve(answer),
      body: [element("p", {}, text.prompt(fileName)), element("div", { class: "dialog-actions" },
        choice("keep-working", "button-secondary"), choice("close", "button-secondary"), choice("download", "button-primary"))],
    });
  });
}
