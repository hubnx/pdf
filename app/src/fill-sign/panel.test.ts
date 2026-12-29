// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { beforeEach, expect, test, vi } from "vitest";
import { signatureInkHex } from "../signature/ink-colours.ts";
import type { SavedSignature, Signatures } from "../signature/saved.ts";
import { inkFromStrokes, inkFromText } from "../signature/ink.ts";
import { handwritingFonts } from "../signature/type.ts";
import type { Ink } from "../signature/trace.ts";
import type { Marks, MarksState, NewMark } from "../viewer/marks.ts";
import { words } from "../words.ts";
import { makeFillAndSign } from "./panel.ts";

// A canvas needs a real browser, so the browser check covers the drawing itself.
vi.mock("../signature/ink.ts", () => ({ drawStrokes: vi.fn(), inkFromStrokes: vi.fn(), inkFromText: vi.fn() }));

const text = words.fillAndSign;
const ink: Ink = { edges: [Float32Array.of(0, 0, 400, 0, 400, 50, 0, 50)], width: 400, height: 50 };
const { black, red } = signatureInkHex;
let state: MarksState;
let marks: { [Name in keyof Marks]: ReturnType<typeof vi.fn<Marks[Name]>> };
let panel: HTMLElement;
let today: Date;
let saved: SavedSignature[];
let signatures: Signatures;

class TestFontFace {
  constructor(readonly family: string, readonly source: string) {}
  load() { return loadFile(this); }
}

const loadFile = vi.fn(async (face: TestFontFace) => face);
const addFace = vi.fn<(face: TestFontFace) => void>();
const loadedFamilies = () => loadFile.mock.calls.map(([face]) => face.family);
const addedFamilies = () => addFace.mock.calls.map(([face]) => face.family);

beforeEach(() => {
  today = new Date(2026, 11, 21);
  vi.mocked(inkFromStrokes).mockReturnValue(null);
  vi.mocked(inkFromText).mockReturnValue(ink);
  loadFile.mockReset();
  addFace.mockClear();
  Object.defineProperty(window, "FontFace", { value: TestFontFace, configurable: true });
  Object.defineProperty(document, "fonts", { value: { add: addFace }, configurable: true });
  saved = [];
  signatures = {
    list: () => saved,
    keep: vi.fn(async (signature) => { const kept = { ...signature, id: String(saved.length + 1) }; saved = [...saved, kept]; return kept; }),
    remove: vi.fn(async (id) => { saved = saved.filter((signature) => signature.id !== id); return true; }),
  };
  state = { tool: null, canUndo: false, canRedo: false };
  const arm = async (tool: NewMark | null) => { state = { ...state, tool }; made.show(state); };
  marks = {
    getState: vi.fn(() => state),
    setTool: vi.fn(arm),
    addInView: vi.fn(async (mark: NewMark) => arm(mark.kind === "text" ? mark : null)),
    restyleSelected: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    finishEditing: vi.fn(),
  };
  const made = makeFillAndSign({ ownerDocument: document, getMarks: () => marks, signatures, now: () => today });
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

const dialog = () => document.querySelector("dialog")!;
const inDialog = (label: string) => [...dialog().querySelectorAll("button")].find((button) => button.textContent === label)!;
const chooseType = () => dialog().querySelector<HTMLInputElement>('input[value="type"]')!.click();
function type(name: string): void {
  chooseType();
  const field = dialog().querySelector<HTMLInputElement>('input[type="text"]')!;
  field.value = name;
  field.dispatchEvent(new Event("input"));
}
async function makeTyped(name: string): Promise<void> {
  click(text.signature.make);
  type(name);
  inDialog(text.signature.use).click();
  await vi.waitFor(() => expect(document.querySelector("dialog")).toBeNull());
  await vi.waitFor(() => expect(marks.setTool).toHaveBeenCalled());
}

test("Rule: a typed signature is kept on this device and then waits for its place, sized to fit a line", async () => {
  await makeTyped("  Ada Lovelace ");
  expect(inkFromText).toHaveBeenLastCalledWith({ text: "Ada Lovelace", fontFamily: expect.stringContaining("Caveat"), direction: "ltr" });
  expect(saved).toMatchObject([{ use: "signature", description: "Signature: Ada Lovelace", colour: black, ink }]);
  // 400 by 50 pixels of ink shrink to 180 points across. The PDF gets the name as ink only.
  expect(marks.setTool).toHaveBeenLastCalledWith({ kind: "ink", ink, colour: black, description: "Signature", height: 22.5 });
  expect(status()).toBe(text.placingSignature);
  const choice = panel.querySelector<HTMLElement>(".signature-choice")!;
  expect(choice.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(choice);

  click("Signature: Ada Lovelace", 0);
  expect(marks.addInView).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "ink", height: 22.5 }));
});

test("Rule: an empty signature says what is missing, and Cancel makes nothing", async () => {
  click(text.initials.make);
  inDialog(text.initials.use).click();
  await vi.waitFor(() => expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(text.initials.missing));
  type(" ");
  inDialog(text.initials.use).click();
  await vi.waitFor(() => expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(text.initials.missing));
  inDialog(words.cancel).click();
  expect(document.querySelector("dialog")).toBeNull();
  expect(saved).toEqual([]);
  expect(marks.setTool).not.toHaveBeenCalled();
});

test("Rule: drawing loads nothing, Type loads both Latin fonts once and Hebrew adds its own", async () => {
  click(text.signature.make);
  expect(loadFile).not.toHaveBeenCalled();
  dialog().querySelector<HTMLInputElement>('input[value="red"]')!.click();
  const pad = dialog().querySelector("canvas")!;
  pad.setPointerCapture = vi.fn();
  for (const event of ["pointerdown", "pointerup"]) pad.dispatchEvent(new PointerEvent(event, { isPrimary: true }));
  expect(loadFile).not.toHaveBeenCalled();

  chooseType();
  expect(new Set(loadedFamilies())).toEqual(new Set(["Caveat", "Dancing Script"]));
  const latin = loadedFamilies();
  type("Ada");
  type("Léa");
  expect(loadedFamilies()).toEqual(latin);
  type("נועה");
  expect(new Set(loadedFamilies().slice(latin.length))).toEqual(new Set(["Gveret Levin"]));
  await vi.waitFor(() => expect(addFace).toHaveBeenCalledTimes(loadFile.mock.calls.length));
  const count = loadFile.mock.calls.length;
  type("Ada");
  expect(loadFile).toHaveBeenCalledTimes(count);
});

test("Rule: every font loads all its script files at weight 400, never numbered slices", () => {
  click(text.signature.make);
  for (const name of ["Ada", "李明", "김민수", "ليلى", "נועה", "आशा"]) type(name);
  const require = createRequire(import.meta.url);
  for (const { id, displayName } of handwritingFonts) {
    const { subsets } = require(`@fontsource/${id}/metadata.json`) as { subsets: string[] };
    const sources = loadFile.mock.calls.filter(([face]) => face.family === displayName).map(([face]) => face.source);
    expect(sources).toHaveLength(subsets.length);
    for (const script of subsets) expect(sources).toContainEqual(expect.stringContaining(`/${id}-${script}-400-normal.woff2`));
  }
});

test("Rule: each sample changes only when all its files arrive", async () => {
  let finish = () => {};
  loadFile.mockImplementation(async (face) => {
    if (face.source.includes("/caveat-latin-400-")) await new Promise<void>((resolve) => { finish = resolve; });
    return face;
  });
  click(text.signature.make);
  type("Ada");
  expect(dialog().querySelector(".font-sample")!.textContent).toBe("Ada");
  await vi.waitFor(() => expect(addedFamilies()).toContain("Dancing Script"));
  expect(addedFamilies()).not.toContain("Caveat");
  finish();
  await vi.waitFor(() => expect(addedFamilies().sort()).toEqual(loadedFamilies().sort()));
});

test("Rule: Use draws the chosen sample immediately even while its files are on the way", () => {
  loadFile.mockImplementation(() => new Promise(() => {}));
  click(text.signature.make);
  type("Ada");
  const choice = dialog().querySelector<HTMLInputElement>('input[value="dancing-script"]')!;
  choice.click();
  type("Ada L");
  const sample = dialog().querySelector<HTMLElement>(".font-choice input:checked + .font-sample")!;
  expect(sample.style.fontFamily).toContain("Dancing Script");
  inDialog(text.signature.use).click();
  expect(inkFromText).toHaveBeenLastCalledWith({ text: "Ada L", fontFamily: sample.style.fontFamily, direction: sample.dir });
  expect(dialog()).toBeNull();
});

test("Rule: a failed file leaves the sample usable, logs no private text and retries on the next request", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  loadFile.mockImplementation(async (face) => {
    if (face.source.includes("/caveat-latin-400-")) throw new Error("Ada");
    return face;
  });
  click(text.signature.make);
  type("Ada");
  await vi.waitFor(() => expect(report.mock.calls).toEqual([["handwriting.load_failed"]]));
  report.mockRestore();
  expect(addedFamilies()).not.toContain("Caveat");
  inDialog(text.signature.use).click();
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  loadFile.mockReset();
  click(text.signature.make);
  chooseType();
  await vi.waitFor(() => expect(addedFamilies()).toContain("Caveat"));
  expect(new Set(loadedFamilies())).toEqual(new Set(["Caveat"]));
});

test("Rule: the handwriting offered fits the letters of the name", () => {
  click(text.signature.make);
  const offered = () => [...dialog().querySelectorAll('.font-choices input')].map((choice) => choice.getAttribute("aria-label"));
  type("Ada");
  expect(offered()).toEqual(["Caveat", "Dancing Script"]);
  type("\uae40\ubbfc\uc218");
  expect(offered()).toEqual(["Nanum Pen Script"]);
});

test("Rule: a signature the device doesn't keep still works, and says that it's here only for now", async () => {
  vi.mocked(signatures.keep).mockResolvedValue(null);
  await makeTyped("Ada");
  expect(panel.querySelectorAll(".signature-choice")).toHaveLength(1);
  expect(panel.textContent).toContain(text.notKept);
});

test("Rule: removing a signature asks first, and one that waits for its place is put away", async () => {
  await makeTyped("Ada");
  click(`${text.remove}: Signature: Ada`);
  expect(dialog().textContent).toContain(text.removeTitle("Signature: Ada"));
  inDialog(words.cancel).click();
  expect(saved).toHaveLength(1);

  click(`${text.remove}: Signature: Ada`);
  inDialog(text.remove).click();
  await vi.waitFor(() => expect(panel.querySelectorAll(".signature-choice")).toHaveLength(0));
  expect(saved).toEqual([]);
  expect(marks.setTool).toHaveBeenLastCalledWith(null);
  expect(document.activeElement).toBe(buttonNamed(text.signature.make));
});

test("Rule: a signature the device won't remove stays in the list, which says so", async () => {
  await makeTyped("Ada");
  vi.mocked(signatures.remove).mockResolvedValueOnce(false);
  click(`${text.remove}: Signature: Ada`);
  inDialog(text.remove).click();
  await vi.waitFor(() => expect(panel.querySelector('[role="alert"]')!.textContent).toBe(text.notRemoved));
  expect(document.activeElement).toBe(panel.querySelector(".signature-choice"));
  click(`${text.remove}: Signature: Ada`);
  inDialog(text.remove).click();
  await vi.waitFor(() => expect(saved).toEqual([]));
  await vi.waitFor(() => expect(panel.querySelector('[role="alert"]')!.textContent).toBe(""));
});

test("Rule: a signature that isn't kept never reaches the device's storage, not when it's removed either, nor needs an encrypted address", async () => {
  vi.stubGlobal("crypto", { getRandomValues: (values: Uint32Array) => values.fill(7) });
  click(text.signature.make);
  type("Ada");
  dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked = false;
  inDialog(text.signature.use).click();
  await vi.waitFor(() => expect(marks.setTool).toHaveBeenCalled());
  vi.unstubAllGlobals();
  click(`${text.remove}: Signature: Ada`);
  inDialog(text.remove).click();
  await vi.waitFor(() => expect(panel.querySelectorAll(".signature-choice")).toHaveLength(0));
  expect([vi.mocked(signatures.keep).mock.calls.length, vi.mocked(signatures.remove).mock.calls.length]).toEqual([0, 0]);
});
