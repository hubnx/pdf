// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";
import { signatureInkHex } from "../signature/ink-colours.ts";
import type { Marks, MarksState, NewMark } from "../viewer/marks.ts";
import { words } from "../words.ts";
import { makeFillAndSign } from "./panel.ts";

const text = words.fillAndSign;
const { black, red } = signatureInkHex;
let state: MarksState;
let marks: { [Name in keyof Marks]: ReturnType<typeof vi.fn<Marks[Name]>> };
let panel: HTMLElement;
let today: Date;

beforeEach(() => {
  today = new Date(2026, 11, 21);
  state = { tool: null, canUndo: false, canRedo: false };
  const arm = async (tool: NewMark | null) => { state = { ...state, tool }; made.show(state); };
  marks = {
    getState: vi.fn(() => state),
    setTool: vi.fn(arm),
    addInView: vi.fn(async (mark: NewMark) => arm(mark.kind === "text" ? mark : null)),
    restyleSelected: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
  };
  const made = makeFillAndSign({ ownerDocument: document, getMarks: () => marks, now: () => today });
  made.show(state);
  panel = made.panel;
  document.body.replaceChildren(panel);
});

const buttonNamed = (label: string) =>
  [...panel.querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.textContent) === label)!;
const click = (label: string, detail = 1) => buttonNamed(label).dispatchEvent(new MouseEvent("click", { detail, bubbles: true }));
const pressed = () => [...panel.querySelectorAll('[aria-pressed="true"]')].map((button) => button.textContent);
const status = () => panel.querySelector('[role="status"]')!.textContent;
const shownIn = (select: HTMLSelectElement) => [...select.options].find(({ value }) => value === select.value)!.text;
function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

test("Rule: a chosen tool waits for its place, shows that it does, and stops when chosen again", () => {
  expect(pressed()).toEqual([]);
  expect(status()).toBe(text.hint);

  click(text.tools.tick);
  expect(marks.setTool).toHaveBeenLastCalledWith({ kind: "shape", shape: "tick", colour: black });
  expect(pressed()).toEqual([text.tools.tick]);
  expect(status()).toBe(text.placing(text.tools.tick));

  click(text.tools.line);
  expect(pressed()).toEqual([text.tools.line]);
  click(text.tools.line);
  expect(marks.setTool).toHaveBeenLastCalledWith(null);
  expect(pressed()).toEqual([]);
});

test("Rule: from the keyboard a mark lands in the middle of the view, since there is no place to click", () => {
  click(text.tools.circle, 0);
  expect(marks.addInView).toHaveBeenLastCalledWith({ kind: "shape", shape: "circle", colour: black });
  expect(pressed()).toEqual([]);

  click(text.tools.text, 0);
  expect(marks.addInView).toHaveBeenLastCalledWith({ kind: "text", size: 12, colour: black });
  expect(pressed()).toEqual([text.tools.text]);
  // Each press adds one, also while the button shows that its tool is chosen.
  click(text.tools.text, 0);
  expect(marks.addInView).toHaveBeenCalledTimes(3);
});

test("Rule: a tool that waits for its place takes a new color, size and date style at once, and today's date after midnight", () => {
  const [sizeSelect, dateSelect] = panel.querySelectorAll("select");
  click(text.tools.date);
  const { tool } = state;
  expect(tool).toEqual({ kind: "text", size: 12, colour: black, words: dateSelect!.options[0]!.text });

  choose(dateSelect!, "iso");
  choose(sizeSelect!, "18");
  panel.querySelector<HTMLInputElement>('input[value="red"]')!.click();
  expect(tool).toEqual({ kind: "text", size: 18, colour: red, words: "2026-12-21" });
  // Choosing it anew would give up a mark that waits for its page to be drawn.
  expect(marks.setTool).toHaveBeenCalledTimes(1);
  expect(pressed()).toEqual([text.tools.date]);

  today = new Date(2026, 11, 22);
  expect(tool).toMatchObject({ words: "2026-12-22" });
  dateSelect!.dispatchEvent(new Event("focus"));
  expect(shownIn(dateSelect!)).toBe("2026-12-22");
  today = new Date(2026, 11, 23);
  click(text.tools.date);
  expect(shownIn(dateSelect!)).toBe("2026-12-23");

  click(text.tools.circle);
  panel.querySelector<HTMLInputElement>('input[value="black"]')!.click();
  expect(state.tool).toEqual({ kind: "shape", shape: "circle", colour: black });
});

test("Rule: color and size go to the selected marks too, also when the same color is chosen again", () => {
  const red = panel.querySelector<HTMLInputElement>('input[value="red"]')!;
  red.click();
  red.click();
  choose(panel.querySelector("select")!, "18");
  expect(marks.restyleSelected.mock.calls).toEqual([[{ colour: signatureInkHex.red }], [{ colour: signatureInkHex.red }], [{ textSize: 18 }]]);
});

test("Rule: a chosen date style stays chosen on a day when it reads like another", () => {
  const [, dateSelect] = panel.querySelectorAll("select");
  choose(dateSelect!, "day-first");
  click(text.tools.date);
  const readOn = (day: number) => {
    today = new Date(2026, 11, day);
    dateSelect!.dispatchEvent(new Event("focus"));
    return [shownIn(dateSelect!), (state.tool as { words?: string }).words];
  };
  expect(readOn(12)).toEqual(["12/12/2026", "12/12/2026"]);
  expect(readOn(13)).toEqual(["13/12/2026", "13/12/2026"]);
});

test("Rule: Undo and Redo work only while there is something to undo or redo", () => {
  expect(buttonNamed(text.undo).disabled).toBe(true);
  state = { ...state, canUndo: true };
  click(text.tools.dot);
  click(text.undo);
  expect(marks.undo).toHaveBeenCalledTimes(1);
  expect(buttonNamed(text.redo).disabled).toBe(true);
});
