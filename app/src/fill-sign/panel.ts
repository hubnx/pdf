// The Fill & sign tab: what a person can add to the pages. They choose a tool, then click where it goes.
import "./fill-sign.css";
import { elementMaker } from "../shell/element.ts";
import { makeIcon } from "../shell/icons.ts";
import { signatureInkHex } from "../signature/ink-colours.ts";
import type { Marks, MarksState, NewMark } from "../viewer/marks.ts";
import { shapeNames } from "../viewer/shapes.ts";
import { words } from "../words.ts";
import { dateChoices, writeDate, type DateStyle } from "./dates.ts";
import { makeInkChoices } from "./ink-choices.ts";

const tools = ["text", "date", ...shapeNames] as const;
type Tool = (typeof tools)[number];
const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36];

export function makeFillAndSign({ ownerDocument, getMarks, now }: {
  ownerDocument: Document;
  getMarks: () => Marks;
  now: () => Date;
}) {
  const element = elementMaker(ownerDocument);
  const text = words.fillAndSign;
  let colour: string = signatureInkHex.black;
  let textSize = 12;
  let dateStyle: DateStyle = "local";
  /** What waits for its place. */
  let placing: { id: Tool; mark: NewMark } | null = null;

  function choose({ id, mark, isByKeyboard }: { id: Tool; mark: NewMark; isByKeyboard: boolean }): void {
    if (placing?.id === id && !isByKeyboard) { void getMarks().setTool(null); return; }
    placing = { id, mark };
    // The keyboard has no place to click, so the mark lands in the middle of the view.
    void (isByKeyboard ? getMarks().addInView(mark) : getMarks().setTool(mark));
  }
  /** Its color, size and date are the ones of the moment it lands: a tool can wait for its place past another choice, and past midnight. */
  function markFor(tool: Tool): NewMark {
    if (tool === "text") return { kind: "text", get size() { return textSize; }, get colour() { return colour; } };
    if (tool === "date") return { kind: "text", get size() { return textSize; }, get colour() { return colour; }, get words() { return writeDate({ date: now(), style: dateStyle }); } };
    return { kind: "shape", shape: tool, get colour() { return colour; } };
  }

  const historyButton = (name: "undo" | "redo") => {
    const button = element("button", { type: "button", class: "tool-button", "aria-label": text[name], title: text[name] }, makeIcon({ ownerDocument, name }));
    button.addEventListener("click", () => { void getMarks()[name](); });
    return button;
  };
  const undo = historyButton("undo");
  const redo = historyButton("redo");
  const toolButtons = tools.map((tool) => {
    const button = element("button", { type: "button", class: "mark-tool" }, makeIcon({ ownerDocument, name: tool === "line" ? "minus" : tool }), text.tools[tool]);
    button.addEventListener("click", (event) => {
      // The list may still show yesterday's.
      if (tool === "date") writeDates();
      choose({ id: tool, mark: markFor(tool), isByKeyboard: event.detail === 0 });
    });
    return button;
  });
  const status = element("p", { class: "mark-status", role: "status" });

  const sizeSelect = element("select", {}, ...textSizes.map((size) => element("option", { value: String(size), selected: size === textSize }, text.points(size))));
  sizeSelect.addEventListener("change", () => {
    textSize = Number(sizeSelect.value);
    getMarks().restyleSelected({ textSize });
  });
  const dateSelect = element("select", {});
  /** Today in every style. Where two read alike only the first is listed, though the person may have chosen the other yesterday. */
  function writeDates(): void {
    const date = now();
    const choices = dateChoices({ date });
    const chosen = writeDate({ date, style: dateStyle });
    dateSelect.replaceChildren(...choices.map(({ style, text }) => element("option", { value: style }, text)));
    dateSelect.value = choices.find(({ text }) => text === chosen)!.style;
  }
  writeDates();
  dateSelect.addEventListener("focus", writeDates);
  dateSelect.addEventListener("change", () => { dateStyle = dateSelect.value as DateStyle; });

  const panel = element("div", { class: "fill-and-sign" },
    element("div", { class: "mark-heading" }, element("h2", {}, text.heading), undo, redo),
    element("div", { class: "mark-tools" }, ...toolButtons),
    status,
    makeInkChoices({ ownerDocument, onChange(hex) { colour = hex; getMarks().restyleSelected({ colour }); } }),
    element("div", { class: "mark-choices" },
      element("label", {}, text.textSize, sizeSelect),
      element("label", {}, text.dateStyle, dateSelect)),
  );

  return {
    panel,
    show({ tool, canUndo, canRedo }: MarksState): void {
      if (tool !== placing?.mark) placing = null;
      const id = placing?.id;
      tools.forEach((name, index) => toolButtons[index]!.setAttribute("aria-pressed", String(name === id)));
      status.textContent = id === undefined ? text.hint : text.placing(text.tools[id]);
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
  };
}
