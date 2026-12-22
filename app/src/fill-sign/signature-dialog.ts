import { elementMaker } from "../shell/element.ts";
import { openDialog } from "../shell/dialog.ts";
import { signatureInkHex } from "../signature/ink-colours.ts";
import { inkFromStrokes, inkFromText } from "../signature/ink.ts";
import type { NewSignature, SignatureUse } from "../signature/saved.ts";
import type { Ink } from "../signature/trace.ts";
import { handwritingFonts, handwritingFontsFor, isBlankText } from "../signature/type.ts";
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
  let fontId = "";
  /** Shows the name in each handwriting font for the letters it's written in. */
  function showFonts(): void {
    const choices = handwritingFontsFor(nameField.value);
    if (!choices.some(({ id }) => id === fontId)) fontId = choices[0]!.id;
    fonts.replaceChildren(element("legend", {}, shared.handwriting), ...choices.map(({ id, displayName, cssFontFamily, direction }) => {
      const choice = element("input", { type: "radio", name: "handwriting", value: id, checked: id === fontId, "aria-label": displayName });
      choice.addEventListener("change", () => { fontId = id; });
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

  async function make(): Promise<{ ink: Ink | null; description: string }> {
    if (way === "draw") return { ink: inkFromStrokes(pad.getStrokes()), description: text.drawn };
    const name = nameField.value.trim();
    if (isBlankText(name)) return { ink: null, description: "" };
    const { cssFontFamily: fontFamily, direction } = handwritingFonts.find(({ id }) => id === fontId)!;
    // Without its file, the ink takes the font that the sample on screen shows.
    await ownerDocument.fonts.load(`48px ${fontFamily}`, name).catch(() => {});
    return { ink: inkFromText({ text: name, fontFamily, direction }), description: text.typed(name) };
  }
  let isMaking = false;
  async function submit(): Promise<void> {
    // A font may still be on its way. Pressing the button again, or closing the dialog, makes nothing more, and another
    // choice comes too late for this one.
    if (isMaking) return;
    isMaking = true;
    const chosen = { colour, keep: keep.checked };
    const { ink, description } = await make().finally(() => { isMaking = false; });
    if (!dialog.isOpen()) return;
    if (!ink) { say(text.missing); return; }
    dialog.close();
    onMade({ signature: { use, description, colour: chosen.colour, ink }, keep: chosen.keep });
  }

  showFonts();
  chooseWay(way);
  const dialog = openDialog({ ownerDocument, title: text.make, body: [form] });
  cancel.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", (event) => { event.preventDefault(); void submit(); });
}
