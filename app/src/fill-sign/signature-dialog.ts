import { loadHandwriting } from "../fonts/handwriting.ts";
import { elementMaker } from "../shell/element.ts";
import { openDialog } from "../shell/dialog.ts";
import { signatureInkHex } from "../signature/ink-colours.ts";
import { inkFromStrokes, inkFromText } from "../signature/ink.ts";
import type { NewSignature, SignatureUse } from "../signature/saved.ts";
import type { Ink } from "../signature/trace.ts";
import { handwritingFonts, handwritingFontsFor, isBlankText, type HandwritingFontSpec } from "../signature/type.ts";
import { words } from "../words.ts";
import { makeInkChoices } from "./ink-choices.ts";
import { makeSignaturePad } from "./signature-pad.ts";

type Way = keyof typeof words.fillAndSign.ways;

/** Asks a person to draw their signature or initials, or to type them in a handwriting font. */
export function askForSignature({ ownerDocument, use, onMade }: {
  ownerDocument: Document;
  use: SignatureUse;
  onMade: (made: { signature: NewSignature; keep: boolean }) => void;
}): void {
  const element = elementMaker(ownerDocument);
  const shared = words.fillAndSign;
  const text = shared[use];
  let way: Way = "draw";
  let colour: string = signatureInkHex.black;

  const problem = element("p", { class: "dialog-problem", role: "alert" });
  const say = (message: string) => { problem.textContent = message; };
  const pad = makeSignaturePad({ ownerDocument, label: text.drawLabel, colour, onChange: () => say("") });
  const clear = element("button", { type: "button", class: "button-secondary" }, shared.clear);
  clear.addEventListener("click", pad.clear);

  const nameField = element("input", { type: "text", autocomplete: use === "signature" ? "name" : "off", maxlength: "80" });
  const fonts = element("fieldset", { class: "font-choices" });
  let selected: HandwritingFontSpec = handwritingFonts[0];
  /** Shows the name in each handwriting font for the letters it's written in. */
  function showFonts(): void {
    if (way !== "type") return;
    const choices = handwritingFontsFor(nameField.value);
    if (!choices.includes(selected)) selected = choices[0]!;
    fonts.replaceChildren(element("legend", {}, shared.handwriting), ...choices.map((font) => {
      void loadHandwriting({ ownerDocument, font });
      const { id, displayName, cssFontFamily, direction } = font;
      const choice = element("input", { type: "radio", name: "handwriting", value: id, checked: font === selected, "aria-label": displayName });
      choice.addEventListener("change", () => { selected = font; });
      const sample = element("span", { class: "font-sample", dir: direction, "aria-hidden": "true" }, nameField.value.trim() || text.nameLabel);
      sample.style.fontFamily = cssFontFamily;
      sample.style.color = colour;
      return element("label", { class: "font-choice" }, choice, sample);
    }));
  }
  nameField.addEventListener("input", () => { say(""); showFonts(); });

  const panels: Record<Way, HTMLElement> = {
    draw: element("div", { class: "signature-way" }, pad.element, clear),
    type: element("div", { class: "signature-way" }, element("label", { class: "dialog-field" }, text.nameLabel, nameField), fonts),
  };
  function chooseWay(chosen: Way): void {
    way = chosen;
    showFonts();
    say("");
    for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== chosen;
  }
  const ways = element("fieldset", { class: "way-choices", "aria-label": shared.way }, ...(Object.keys(panels) as Way[]).map((name) => {
    const choice = element("input", { type: "radio", name: "signature-way", value: name, checked: name === way });
    choice.addEventListener("change", () => chooseWay(name));
    return element("label", { class: "way-choice" }, choice, shared.ways[name]);
  }));

  const keep = element("input", { type: "checkbox", checked: true, "aria-describedby": "keep-note" });
  const cancel = element("button", { type: "button", class: "button-secondary" }, words.cancel);
  const form = element("form", { class: "dialog-form" },
    ways, ...Object.values(panels),
    makeInkChoices({ ownerDocument, onChange(hex) { colour = hex; pad.setColour(hex); showFonts(); } }),
    element("div", {},
      element("label", { class: "dialog-check" }, keep, shared.keep),
      element("p", { class: "dialog-note", id: "keep-note" }, shared.keepNote)),
    problem,
    element("div", { class: "dialog-actions" }, cancel, element("button", { type: "submit", class: "button-primary" }, text.use)),
  );

  function make(): { ink: Ink | null; description: string } {
    if (way === "draw") return { ink: inkFromStrokes(pad.getStrokes()), description: text.drawn };
    const name = nameField.value.trim();
    if (isBlankText(name)) return { ink: null, description: "" };
    const { cssFontFamily: fontFamily, direction } = selected;
    // Draw now so a font arriving later cannot change the signature the person chose.
    return { ink: inkFromText({ text: name, fontFamily, direction }), description: text.typed(name) };
  }

  chooseWay(way);
  const dialog = openDialog({ ownerDocument, title: text.make, body: [form] });
  cancel.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const { ink, description } = make();
    if (!ink) { say(text.missing); return; }
    dialog.close();
    onMade({ signature: { use, description, colour, ink }, keep: keep.checked });
  });
}
