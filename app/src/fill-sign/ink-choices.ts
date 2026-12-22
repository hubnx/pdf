import { elementMaker } from "../shell/element.ts";
import { signatureInkHex, type SignatureInkColour } from "../signature/ink-colours.ts";
import { words } from "../words.ts";

const inks = Object.keys(signatureInkHex) as SignatureInkColour[];

/** Black, blue or red. The first is chosen to begin with. Choosing the same one again counts too: another mark may be selected by then. */
export function makeInkChoices({ ownerDocument, onChange }: { ownerDocument: Document; onChange: (hex: string) => void }): HTMLElement {
  const element = elementMaker(ownerDocument);
  // Radio buttons in the PDF's own form would join these if their name was the same.
  const name = `ink-${Math.random()}`;
  return element("fieldset", { class: "ink-choices" }, element("legend", {}, words.fillAndSign.colour), ...inks.map((ink, index) => {
    const choice = element("input", { type: "radio", name, value: ink, checked: index === 0 });
    choice.addEventListener("click", () => onChange(signatureInkHex[ink]));
    const swatch = element("span", { class: "ink-swatch" });
    swatch.style.background = signatureInkHex[ink];
    return element("label", { class: "ink-choice" }, choice, swatch, words.fillAndSign.colours[ink]);
  }));
}
