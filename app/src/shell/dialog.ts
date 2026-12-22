import "./dialog.css";
import { elementMaker } from "./element.ts";

let dialogCount = 0;

/**
 * A window over the page, on the browser's own modal dialog: the focus stays inside it, Escape closes it, and the focus
 * then goes back where it was. `onClose` runs once, however it closes.
 */
export function openDialog({ ownerDocument, title, body, onClose }: {
  ownerDocument: Document;
  title: string;
  body: readonly Node[];
  onClose?: () => void;
}): { close(): void; isOpen(): boolean } {
  const element = elementMaker(ownerDocument);
  const heading = element("h2", { class: "dialog-title", id: `dialog-title-${++dialogCount}` }, title);
  const dialog = element("dialog", { class: "dialog", "aria-labelledby": heading.id }, heading, ...body);
  dialog.addEventListener("close", () => { dialog.remove(); onClose?.(); }, { once: true });
  ownerDocument.body.append(dialog);
  dialog.showModal();
  // The browser says that a dialog has closed a moment after it did.
  return { close: () => dialog.close(), isOpen: () => dialog.open };
}
