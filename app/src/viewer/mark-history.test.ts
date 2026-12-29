// @vitest-environment happy-dom
import { AnnotationEditorParamsType, FeatureTest, type AnnotationEditorUIManager } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, onTestFinished, test, vi } from "vitest";
import { measureLetters, openPages, press, settled, signature, text, tick } from "./marks-fixture.ts";

interface Saved {
  annotationType: number;
  pageIndex: number;
  rect: number[];
  color: number[];
  opacity?: number;
  thickness?: number;
  fontSize?: number;
  value?: string;
  paths?: { points: Float32Array[] };
  lines?: Float32Array[];
  /** What a screen reader says of a signature. */
  accessibilityData?: { alt: string };
}
/** The same marks in the same order, each at its place within a twentieth of a point, and its ink with it. */
function expectMarks(now: Saved[], before: Saved[], message?: string): void {
  const looks = ({ annotationType, pageIndex, color, opacity, thickness, fontSize, value, accessibilityData }: Saved) =>
    [annotationType, pageIndex, color, opacity, thickness, fontSize, value, accessibilityData?.alt];
  expect(now.map(looks), message).toEqual(before.map(looks));
  const places = ({ rect, paths, lines }: Saved) => [...rect, ...(paths?.points ?? lines ?? []).flatMap((line) => [...line])].filter(Number.isFinite);
  now.forEach((mark, index) => {
    const [there, wanted] = [places(mark), places(before[index]!)];
    expect(there.length, message).toBe(wanted.length);
    expect(Math.max(...there.map((place, side) => Math.abs(place - wanted[side]!))), message).toBeLessThan(0.05);
  });
}
/** Moves the selected marks as a drag does, by points on the screen. */
function drag(manager: AnnotationEditorUIManager, right: number, down: number): void {
  const [mark] = [...manager.getEditors(0), ...manager.getEditors(1)].filter(({ isSelected }) => isSelected);
  const scale = manager.viewParameters.realScale;
  manager.setUpDragSession();
  manager.dragSelectedEditors(...(mark.screenToPageTranslation(right * scale, down * scale) as [number, number]));
  manager.endDragSession();
}
type Pages = Awaited<ReturnType<typeof openPages>>;
async function type({ marks, manager }: Pages, words: string): Promise<void> {
  // The keyboard is on the button for text by then.
  (document.activeElement as HTMLElement).blur();
  await marks.addInView(text);
  await settled();
  const [box] = [...manager.getEditors(0), ...manager.getEditors(1)].filter(({ isSelected }) => isSelected);
  box.editorDiv.textContent = words;
  manager.commitOrRemove();
  await settled();
}

test("Rule: a move is taken back and made again while its page is off screen, on every page and after a zoom", async () => {
  for (const more of ["", "/Rotate 90", "/Rotate 180", "/Rotate 270"]) for (const kind of ["tick", "signature", "text"]) {
    const pages = await openPages(more);
    const { marks, manager, eventBus, draw, saved } = pages;
    const page = await draw();
    measureLetters();
    await (kind === "text" ? type(pages, "Ada") : marks.addInView(kind === "tick" ? tick : signature));
    const before = saved();
    drag(manager, 20, -15);
    const after = saved();
    expect(Math.abs(after[0].rect[0] - before[0].rect[0]), `${kind} ${more}`).toBeGreaterThan(10);

    page.remove();
    await draw(2);
    eventBus.dispatch("pagechanging", { pageNumber: 2 });
    eventBus.dispatch("scalechanging", { scale: 3 });
    await marks.undo();
    expectMarks(saved(), before, `${kind} ${more} off screen`);
    await marks.redo();
    expectMarks(saved(), after, `${kind} ${more} again`);
    await marks.undo();
    await draw();
    expectMarks(saved(), before, `${kind} ${more} back on screen`);
  }
}, 20_000);

test("Rule: a mark keeps its size and place when it's moved after a zoom its page wasn't on screen for, and at the edge of its page", async () => {
  for (const mark of [tick, signature]) {
    const { marks, manager, eventBus, draw, saved } = await openPages();
    const page = await draw();
    await marks.addInView(mark);
    drag(manager, -500, 500);
    const [corner] = saved();
    expect(corner.rect.slice(0, 2).map(Math.round)).toEqual([10, 20]);
    for (const scale of [0.3, 3]) eventBus.dispatch("scalechanging", { scale });
    expectMarks(saved(), [corner]);
    page.remove();
    eventBus.dispatch("scalechanging", { scale: 0.5 });
    await draw();
    expectMarks(saved(), [corner]);
    manager.setSelected([...manager.getEditors(0)][0]);
    drag(manager, 30, -40);
    const [moved] = saved();
    expect(moved.rect.map((side: number, index: number) => Math.round(side - corner.rect[index]))).toEqual([30, 40, 30, 40]);
  }
});

test("Rule: arrow keys pressed in one go are one step for each mark, and a move that the edge of the page stops is none", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  await marks.addInView(tick);
  const start = saved();
  const [first] = manager.getEditors(0);
  press("ArrowRight");
  press("ArrowUp", { ctrlKey: true });
  const second = saved();
  first.div.focus();
  press("ArrowRight");
  const both = saved();
  await marks.undo();
  expectMarks(saved(), second);
  await marks.undo();
  expectMarks(saved(), start);
  // Both at once, as two quick clicks.
  await Promise.all([marks.redo(), marks.redo()]);
  expectMarks(saved(), both);
  expect(marks.getState().canRedo).toBe(false);
  const [left, right] = [...manager.getEditors(0)];
  manager.setSelected(left);
  press("ArrowDown");
  manager.toggleSelected(right);
  press("ArrowDown");
  await marks.undo();
  expect(saved().map(({ rect }, index) => rect[1] - both[index].rect[1])).toEqual([expect.closeTo(-1, 1), expect.closeTo(0, 1)]);
  await marks.undo();

  vi.useFakeTimers();
  try {
    manager.setSelected([...manager.getEditors(0)][0]);
    drag(manager, -500, 0);
    await Promise.resolve();
    await marks.undo();
    expect(marks.getState().canRedo).toBe(true);
    await marks.redo();
    await marks.undo();
    [...manager.getEditors(0)][0].div.focus();
    for (const moved of [-1, -2]) {
      press("ArrowLeft");
      await vi.advanceTimersByTimeAsync(1_100);
      expect(saved()[0].rect[0] - both[0].rect[0]).toBeCloseTo(moved, 1);
    }
    // A pause ends a step, and a new step ends what could be made again.
    expect(marks.getState().canRedo).toBe(false);
    await marks.undo();
    await marks.undo();
    expectMarks(saved(), both);
  } finally { vi.useRealTimers(); }
});

test("Rule: a move by arrow keys is a step of its own, whatever comes right after it", async () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  await draw();
  await marks.addInView(tick);
  await marks.addInView(tick);
  const start = saved();
  const nudge = (mark: { div: HTMLElement }) => { mark.div.focus(); press("ArrowRight"); return saved(); };

  const nudged = nudge([...manager.getEditors(0)][0]);
  press("Delete");
  await marks.undo();
  expectMarks(saved(), nudged);
  await marks.undo();
  expectMarks(saved(), start);

  // The mark is held, already somewhere else, when pdf.js tells of the keys.
  const [held] = [...manager.getEditors(0)];
  const nudgedAgain = nudge(held);
  held.div.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  manager.setUpDragSession();
  manager.dragSelectedEditors(30, 30);
  await vi.advanceTimersByTimeAsync(1_100);
  held.div.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  manager.endDragSession();
  await Promise.resolve();
  const dragged = saved();
  await marks.undo();
  expectMarks(saved(), nudgedAgain);
  await marks.redo();
  expectMarks(saved(), dragged);
  for (let times = 0; times < 2; times += 1) await marks.undo();
  expectMarks(saved(), start);

  // The same while one is being sized with the keys.
  const [last] = [...manager.getEditors(0)];
  nudge(last);
  press("Enter");
  press("ArrowLeft", { ctrlKey: true });
  await vi.advanceTimersByTimeAsync(1_100);
  press("Escape");
  await Promise.resolve();
  expect(await undoSteps()).toBe(4);
});

test("Rule: sizing a mark by keys is a step of its own, also when its Delete button is pressed right after it", async () => {
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  await draw();
  await marks.addInView(tick);
  await settled();
  press("Enter");
  press("ArrowLeft", { ctrlKey: true });
  const [{ div }] = manager.getEditors(0);
  const button = div.querySelector(".deleteButton")!;
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
  await Promise.resolve();
  // What the browser does next.
  if (document.activeElement !== document.body) (document.activeElement as HTMLElement).blur();
  await Promise.resolve();
  const sized = saved();
  button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settled();
  expect(saved()).toEqual([]);
  await marks.undo();
  expectMarks(saved(), sized);
  expect(await undoSteps()).toBe(2);
});

test("Rule: a move and a sizing by keys are changes as soon as the app asks, once each, and the mark keeps the keyboard", async () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const { marks, manager, draw, onEdited } = await openPages();
  await draw();
  await marks.addInView(tick);
  await vi.advanceTimersByTimeAsync(10);
  const [mark] = manager.getEditors(0);
  onEdited.mockClear();
  press("ArrowRight");
  expect(onEdited).not.toHaveBeenCalled();
  marks.finishEditing();
  expect(onEdited).toHaveBeenCalledTimes(1);

  press("Enter");
  press("ArrowRight", { ctrlKey: true });
  marks.finishEditing();
  expect(onEdited).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(mark.div);
  // Its ink is as wide as its box now, so a copy has it whole.
  const { rect: [left, , right], paths: { points } } = mark.serialize(true);
  const across = points.flatMap((line: number[]) => line.filter((_, index) => index % 2 === 0));
  expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(right - left - mark.serialize(true).thickness, 0);

  await vi.advanceTimersByTimeAsync(1_100);
  marks.finishEditing();
  expect(onEdited).toHaveBeenCalledTimes(2);
});

test("Rule: each new size, look, deletion, retyped and emptied text is one step, and all of them can be taken back and made again", async () => {
  const pages = await openPages();
  const { marks, manager, draw, saved } = pages;
  await draw();
  measureLetters();
  const seen = [saved()];
  const see = async () => { await settled(); seen.push(saved()); };
  await marks.addInView(tick);
  await see();
  press("Enter");
  press("ArrowLeft", { ctrlKey: true });
  press("ArrowLeft", { ctrlKey: true });
  press("Escape");
  await see();
  manager.updateParams(AnnotationEditorParamsType.INK_COLOR, "#0000cc");
  manager.updateParams(AnnotationEditorParamsType.INK_THICKNESS, 4);
  await see();
  // One of the 256 steps a colour picker has.
  manager.updateParams(AnnotationEditorParamsType.INK_OPACITY, 254 / 255);
  await see();
  await type(pages, "Ada");
  await see();
  const box = () => [...manager.getEditors(0)].find(({ editorType }) => editorType === "freetext");
  manager.setSelected(box());
  manager.updateParams(AnnotationEditorParamsType.FREETEXT_SIZE, 24);
  await see();
  for (const words of ["Ada Lovelace", "Ada Lovelacy", ""]) {
    // In a browser the words of a box that isn't open can't have the keyboard.
    box().editorDiv.blur();
    box().enterInEditMode();
    box().editorDiv.textContent = words;
    manager.commitOrRemove();
    await see();
  }
  manager.selectAll();
  manager.delete();
  await see();
  expect(seen.map((marks) => marks.map(({ value }: Saved) => value))).toEqual([[], [undefined], [undefined], [undefined], [undefined], [undefined, "Ada"], [undefined, "Ada"], [undefined, "Ada Lovelace"], [undefined, "Ada Lovelacy"], [undefined], []]);

  for (const wanted of seen.slice(0, -1).reverse()) { await marks.undo(); expectMarks(saved(), wanted); }
  expect(marks.getState()).toMatchObject({ canUndo: false, canRedo: true });
  for (const wanted of seen.slice(1)) { await marks.redo(); expectMarks(saved(), wanted); }
  expect(marks.getState()).toMatchObject({ canUndo: true, canRedo: false });
});

test("Rule: a text box that is empty for a moment while its words change keeps the old ones until the typing ends", async () => {
  const pages = await openPages();
  const { marks, manager, draw, saved, undoSteps } = pages;
  await draw();
  measureLetters();
  await type(pages, "Ada");
  const [box] = manager.getEditors(0);
  box.editorDiv.blur();
  box.enterInEditMode();
  // Every letter would copy every mark.
  const copy = vi.spyOn(box, "serialize");
  box.editorDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
  expect(copy).not.toHaveBeenCalled();
  copy.mockRestore();
  box.editorDiv.textContent = "";
  // pdf.js tells of the last arrow keys only now, a second late.
  manager.addCommands({ cmd: () => {}, undo: () => {}, mustExec: false } as never);
  await settled();
  box.editorDiv.textContent = "Ada Lovelace";
  manager.commitOrRemove();
  await settled();
  await marks.undo();
  expect(saved().map(({ value }) => value)).toEqual(["Ada"]);
  expect(await undoSteps()).toBe(1);
});

test("Rule: Undo while a mark is being sized with the keyboard takes back the size, not the mark, and leaves the keyboard on it", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  const before = saved();
  press("Enter");
  press("ArrowLeft", { ctrlKey: true });
  await marks.undo();
  expectMarks(saved(), before);
  expect(document.activeElement).toBe([...manager.getEditors(0)][0].div);
  await marks.redo();
  const larger = saved();
  expect(larger[0].rect[2] - larger[0].rect[0]).toBeGreaterThan(before[0].rect[2] - before[0].rect[0] + 2);
  // The same with the mark's own keys. A cut, too, takes the new size along.
  await marks.undo();
  press("Enter");
  press("ArrowLeft", { ctrlKey: true });
  press("x", { ctrlKey: true });
  expectMarks(saved(), larger);
  await settled();
  press("Enter");
  press("ArrowRight", { ctrlKey: true });
  press("z", { ctrlKey: true });
  await settled();
  expectMarks(saved(), larger);
  // On a Mac it's Cmd. pdf.js hears it only from the mark itself.
  press("Enter");
  press("z", { metaKey: true });
  expect(document.activeElement).toBe([...manager.getEditors(0)][0].div);
});

test("Rule: Undo keeps which mark lies on top of another", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  const colours = ["#cc0000", "#00cc00", "#0000cc"];
  for (const colour of colours) await marks.addInView({ ...tick, colour } as typeof tick);
  const before = saved();
  manager.setSelected([...manager.getEditors(0)][0]);
  manager.delete();
  await marks.undo();
  expectMarks(saved(), before);
  await marks.redo();
  expect(saved().map(({ color }) => color)).toEqual([[0, 204, 0], [0, 0, 204]]);
});

test("Rule: a mark that is held with the pointer waits to be let go, for an Undo and for every key", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  const presses = (target: Element, how: PointerEventInit = {}) => target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ...how }));
  const undoWorks = async () => { await marks.undo(); const isGone = saved().length === 0; await marks.redo(); return isGone; };
  for (const end of ["pointerup", "pointercancel", "blur"]) {
    const [held] = manager.getEditors(0);
    held.div.focus();
    presses(held.div, { pointerId: 1 });
    expect(await undoWorks(), end).toBe(false);
    const before = saved();
    for (const key of ["ArrowRight", "Delete"]) press(key);
    expectMarks(saved(), before, end);
    (end === "blur" ? window : held.div).dispatchEvent(new PointerEvent(end, { bubbles: end !== "blur", pointerId: end === "blur" ? 0 : 1 }));
    expect(held.isSelected, end).toBe(true);
    // It was let go in another window.
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 30, clientY: 30, pointerId: 1 }));
    expectMarks(saved(), before, end);
    expect(await undoWorks(), end).toBe(true);
  }
  // A touch that turns into scrolling.
  manager.unselectAll();
  const [{ div }] = manager.getEditors(0);
  for (const name of ["pointerdown", "pointercancel"]) div.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: 1 }));
  document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 2 }));
  expect(manager.hasSelection).toBe(false);
  // Nobody may ever hear the end of these: the right button, a Mac's click with Ctrl, and the scroll bar.
  vi.spyOn(FeatureTest, "platform", "get").mockReturnValue({ ...FeatureTest.platform, isMac: true });
  onTestFinished(() => { vi.restoreAllMocks(); });
  const mark = () => [...manager.getEditors(0)][0].div;
  for (const press of [() => presses(mark(), { button: 2 }), () => presses(mark(), { ctrlKey: true }), () => presses(document.body.firstElementChild!)]) {
    press();
    expect(await undoWorks()).toBe(true);
    // Nor of this one, until the next press.
    presses(mark());
    expect(await undoWorks()).toBe(false);
  }
});

test("Rule: a mark stays on its page, however far it's dragged", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  (await draw(2)).div.getBoundingClientRect = () => new DOMRect(0, 200, 200, 400);
  await marks.addInView(tick);
  const [{ div }] = manager.getEditors(0);
  // Over the second page.
  div.getBoundingClientRect = () => new DOMRect(50, 250, 10, 10);
  drag(manager, 0, 250);
  const [{ pageIndex, rect }] = saved();
  expect([pageIndex, Math.round(rect[1])]).toEqual([0, 20]);
});

test("Rule: a text box whose page leaves the screen keeps its words, and isn't selected when the page is back", async () => {
  const { marks, manager, viewer, eventBus, draw, saved } = await openPages();
  const { remove } = await draw();
  measureLetters();
  await marks.addInView(text);
  await settled();
  const [box] = manager.getEditors(0);
  box.editorDiv.focus();
  box.editorDiv.textContent = "Ada";
  await draw(2);
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  remove();
  expect([box.isSelected, box.div.classList.contains("selectedEditor"), manager.hasSelection]).toEqual([false, false, false]);
  expect(saved().map(({ value }) => value)).toEqual(["Ada"]);

  // One on another page stays open.
  const again = await draw();
  viewer.currentPageNumber = 2;
  await marks.addInView(text);
  await settled();
  again.remove();
  expect([...manager.getEditors(1)][0].isInEditMode()).toBe(true);
});

test("Rule: a mark whose page leaves the screen is selected no longer, so no key changes what the reader can't see", async () => {
  const { marks, manager, viewer, eventBus, draw, saved } = await openPages();
  const { remove } = await draw();
  await marks.addInView(tick);
  const before = saved();
  viewer.currentPageNumber = 2;
  await draw(2);
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  remove();
  expect(manager.hasSelection).toBe(false);
  press("ArrowRight");
  press("Delete");
  expectMarks(saved(), before);
});

test("Rule: the last 200 changes can be taken back", async () => {
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  await draw();
  await marks.addInView(tick);
  for (let change = 1; change <= 205; change += 1) {
    manager.updateParams(AnnotationEditorParamsType.INK_COLOR, `#0000${change.toString(16).padStart(2, "0")}`);
    await Promise.resolve();
  }
  expect(await undoSteps()).toBe(200);
  expect(saved()[0].color).toEqual([0, 0, 5]);
});

test("Rule: a PDF that closes while a person types says nothing more about its marks", async () => {
  const { marks, manager, draw, onChange, close } = await openPages();
  const { remove } = await draw();
  await marks.addInView(tick);
  (document.activeElement as HTMLElement).blur();
  await marks.addInView(text);
  await settled();
  [...manager.getEditors(0)][1].editorDiv.textContent = "Ada";
  onChange.mockClear();
  close();
  remove();
  await settled();
  await marks.undo();
  expect(onChange).not.toHaveBeenCalled();
});

test("Rule: Undo shows and selects what it changed, and leaves the keyboard where it was unless a mark had it", async () => {
  const { marks, manager, viewer, eventBus, draw } = await openPages();
  const { remove } = await draw();
  const button = document.createElement("button");
  document.body.append(button);
  for (let times = 0; times < 2; times += 1) await marks.addInView(signature);
  drag(manager, 20, 20);
  button.focus();
  const shown = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  onTestFinished(() => shown.mockRestore());
  const editors = () => [...manager.getEditors(0)];
  const selected = () => editors().map(({ isSelected }) => isSelected);
  // The page is there still, somewhere above the page on screen.
  viewer.currentPageNumber = 2;
  await marks.undo();
  expect(selected()).toEqual([false, true]);
  expect(shown.mock.contexts).toEqual([editors()[1].div]);
  expect([document.activeElement, viewer.currentPageNumber]).toEqual([button, 2]);
  shown.mockClear();
  const { div } = editors()[1];
  await marks.undo();
  expect(shown.mock.contexts).toEqual([div]);
  await marks.redo();
  await marks.redo();

  remove();
  const second = await draw(2);
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  await marks.undo();
  expect(viewer.currentPageNumber).toBe(1);
  await draw();
  await vi.waitFor(() => expect(selected()).toEqual([false, true]));

  // Its page is there still, but was hidden by a zoom while the reader was away.
  viewer.currentPageNumber = 2;
  manager.getLayer(0)!.div.hidden = true;
  await marks.redo();
  expect(viewer.currentPageNumber).toBe(1);
  // The reader moves on before it's drawn.
  viewer.currentPageNumber = 2;
  eventBus.dispatch("annotationeditorlayerrendered", { pageNumber: 1 });
  await settled();
  expect(selected()).toEqual([false, false]);
  manager.getLayer(0)!.div.hidden = false;

  // What an Undo takes away can be on another page as well.
  viewer.currentPageNumber = 2;
  await marks.addInView(tick);
  viewer.currentPageNumber = 1;
  second.remove();
  await marks.undo();
  expect(viewer.currentPageNumber).toBe(2);
});

test("Rule: while Undo waits for its page, a second Undo or a mark that the person selects takes its place, so Delete never removes two", async () => {
  const { marks, manager, viewer, draw } = await openPages();
  await draw(2);
  viewer.currentPageNumber = 2;
  await marks.addInView(tick);
  viewer.currentPageNumber = 1;
  let { remove } = await draw();
  for (let times = 0; times < 2; times += 1) await marks.addInView(tick);
  const all = () => [...manager.getEditors(0), ...manager.getEditors(1)];
  const selected = () => all().map(({ isSelected }) => isSelected);
  for (const index of [1, 0]) {
    manager.setSelected(all()[index]);
    drag(manager, 10, 10);
    await Promise.resolve();
  }
  const leave = () => { remove(); viewer.currentPageNumber = 2; };

  leave();
  await Promise.all([marks.undo(), marks.undo()]);
  ({ remove } = await draw());
  await settled();
  expect(selected()).toEqual([false, true, false]);

  leave();
  await marks.redo();
  manager.setSelected(all()[2]);
  await draw();
  await settled();
  expect(selected()).toEqual([false, false, true]);
});

test("Rule: a mark's own keys leave the keyboard on the mark, or on the pages when it's gone", async () => {
  const { marks, manager, draw } = await openPages();
  const { div } = await draw();
  await marks.addInView(tick);
  // Nothing to do again.
  await marks.redo();
  expect(document.activeElement).toBe([...manager.getEditors(0)][0].div);
  await marks.undo();
  expect(document.activeElement).toBe(document.body.firstElementChild);
  await marks.addInView(tick);
  press("Escape");
  expect(document.activeElement).toBe(div);
});

test("Rule: a paste is one step, and Redo brings the marks back where they were pasted", async () => {
  const pages = await openPages();
  const { marks, manager, eventBus, draw, saved } = pages;
  await draw();
  await draw(2);
  measureLetters();
  for (const mark of [tick, signature]) await marks.addInView(mark);
  await type(pages, "Ada");
  const copied = JSON.stringify([...manager.getEditors(0)].map((mark) => mark.serialize(true)));
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  const clipboardData = { types: ["application/pdfjs"], items: [], getData: () => copied };
  document.body.dispatchEvent(Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData }));
  await vi.waitFor(() => expect(saved()).toHaveLength(6));
  await settled();
  const pasted = saved();
  await marks.undo();
  expect(saved()).toHaveLength(3);
  eventBus.dispatch("scalechanging", { scale: 3 });
  await marks.redo();
  expectMarks(saved(), pasted);
});

test("Rule: any run of changes can be walked back and forward, while the zoom changes and pages come and go", async () => {
  const kinds = [tick, signature];
  for (const [seed, more] of ["/UserUnit 2", "/Rotate 90", "/Rotate 180", "/Rotate 270"].entries()) {
    let state = seed + 1;
    /** The same numbers in every run, from 0 up to `limit`. */
    const random = (limit: number) => { state = (state * 48_271) % 2_147_483_647; return state % limit; };
    const pages = await openPages(more);
    const { marks, manager, viewer, eventBus, draw, saved } = pages;
    let shown = await draw();
    measureLetters();
    const all = () => [...manager.getEditors(viewer.currentPageNumber - 1)];
    async function look(): Promise<void> {
      if (random(2) === 0) eventBus.dispatch("scalechanging", { scale: 0.3 + random(50) / 10 });
      if (random(3) > 0) return;
      shown.remove();
      viewer.currentPageNumber = 1 + random(2);
      eventBus.dispatch("pagechanging", { pageNumber: viewer.currentPageNumber });
      shown = await draw(viewer.currentPageNumber);
    }
    const seen = [saved()];
    for (let turn = 0; turn < 40; turn += 1) {
      await look();
      const [mark] = all().slice(random(Math.max(1, all().length)));
      const act = mark ? random(8) : random(3);
      if (mark) manager.setSelected(mark);
      if (act < 2) await marks.addInView(kinds[act]!);
      else if (act === 2) await type(pages, `Ada ${turn}`);
      else if (act < 5) drag(manager, random(80) - 40, random(80) - 40);
      else if (act === 5) manager.updateParams(AnnotationEditorParamsType[mark.editorType === "freetext" ? "FREETEXT_COLOR" : "INK_COLOR"], `#0000${10 + turn}`);
      else if (act === 6 && mark.editorType !== "freetext") { mark.div.focus(); press("Enter"); press("ArrowRight", { ctrlKey: true }); press("Escape"); }
      else if (act === 7 && random(2) === 0) manager.delete();
      await settled();
      const now = saved();
      const last = seen.at(-1)!;
      const looks = ({ color, rect }: Saved) => [...color, ...rect];
      const isSame = now.length === last.length && now.every((mark, index) => looks(mark).every((look, place) => Math.abs(look - looks(last[index])[place]!) < 0.01));
      if (!isSame) seen.push(now);
    }
    expect(seen.length, more).toBeGreaterThan(20);
    for (const [back, wanted] of seen.slice(0, -1).reverse().entries()) { await look(); await marks.undo(); expectMarks(saved(), wanted, `${more} back ${back}`); }
    expect(marks.getState().canUndo, more).toBe(false);
    for (const [forward, wanted] of seen.slice(1).entries()) { await look(); await marks.redo(); expectMarks(saved(), wanted, `${more} forward ${forward}`); }
    expect(marks.getState().canRedo, more).toBe(false);
  }
}, 60_000);
