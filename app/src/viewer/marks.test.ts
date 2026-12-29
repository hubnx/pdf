// @vitest-environment happy-dom
import { AnnotationEditorLayer, AnnotationEditorType } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, PDFPageView } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { expect, test, vi } from "vitest";
import { measureLetters, middleOf, openPages, press, settled, signature, text, tick } from "./marks-fixture.ts";
import type { NewMark } from "./marks.ts";
import { shapeNames } from "./shapes.ts";

test("Rule: from the keyboard every shape goes to the middle of what's on screen of the page", async () => {
  for (const shape of shapeNames) {
    const { marks, draw, saved } = await openPages();
    await draw();
    await marks.addInView({ kind: "shape", shape, colour: "#cc0000" });
    const [mark] = saved();
    expect(saved(), shape).toHaveLength(1);
    expect(mark, shape).toMatchObject({ annotationType: AnnotationEditorType.INK, color: [204, 0, 0], pageIndex: 0 });
    expect(middleOf(mark.rect), shape).toEqual([60, 120]);
  }
});

// Each click is at 50 across and 100 down from the corner the reader sees at the top left. These are its places on the page.
const at = { clientX: 50, clientY: -100, bubbles: true };
const places = { "": [60, 320], "/Rotate 90": [110, 70], "/Rotate 180": [160, 120], "/Rotate 270": [110, 370], "/UserUnit 2": [35, 370] };
function expectMiddleAt(rect: number[], place: number[], message: string): void {
  middleOf(rect).forEach((middle, side) => expect(Math.abs(middle - place[side]!), message).toBeLessThanOrEqual(1));
}
function clickOn(page: HTMLElement): void {
  for (const type of ["pointerdown", "pointerup"]) page.dispatchEvent(new PointerEvent(type, at));
  page.dispatchEvent(new MouseEvent("click", at));
}

test("Rule: a mark lands where the person clicks, also on a turned page and on one with its own unit of length", async () => {
  for (const [more, place] of Object.entries(places)) for (const mark of [tick, signature]) {
    const { marks, draw, saved } = await openPages(more);
    const { div } = await draw();
    await marks.setTool(mark);
    clickOn(div);
    await vi.waitFor(() => expect(saved()).toHaveLength(1));
    const [saw] = saved();
    expectMiddleAt(saw.rect, place, `${mark.kind} ${more}`);
    // A tick waits for the next place; a signature goes on once and keeps its colour.
    expect(marks.getState().tool).toBe(mark === tick ? tick : null);
    expect(saw.color).toEqual(mark === tick ? [204, 0, 0] : [0, 0, 204]);
  }
});

test("Rule: a mark that was in the PDF when it was opened, like somebody else's signature, stays on its page and can't be moved or deleted", async () => {
  const { marks, manager, pdf, draw } = await openPages("/Annots [<< /Type /Annot /Subtype /Ink /Rect [50 50 90 70] /InkList [[52 52 88 68]] /C [0 0 1] >>]");
  await draw();
  await marks.addInView(tick);
  await settled();
  expect([...manager.getEditors(0)]).toHaveLength(1);
  // pdf.js tells each page when a tool is on. A page drawn as being edited comes without the marks that were in the PDF.
  const page = await pdf.getPage(1);
  const render = vi.spyOn(page, "render").mockReturnValue({ promise: Promise.resolve() } as never);
  const view = new PDFPageView({ id: 1, defaultViewport: page.getViewport({ scale: 1 }), eventBus: new EventBus(), textLayerMode: 0, annotationMode: 0 } as never);
  view.setPdfPage(page);
  view.toggleEditingMode(true);
  await view.draw();
  expect(render).toHaveBeenCalledWith(expect.objectContaining({ isEditing: false }));
});

test("Rule: Undo and Redo are there when there is something to undo, and a page that comes back is no change", async () => {
  const { marks, draw, saved, undoSteps, onEdited } = await openPages();
  const page = await draw();
  expect(marks.getState()).toMatchObject({ canUndo: false, canRedo: false });
  await marks.addInView(tick);
  await marks.addInView(tick);
  expect(marks.getState()).toMatchObject({ canUndo: true, canRedo: false });
  expect(onEdited).toHaveBeenCalledTimes(2);
  page.remove();
  await draw();
  expect(onEdited).toHaveBeenCalledTimes(2);
  expect(saved()).toHaveLength(2);
  expect(await undoSteps()).toBe(2);
  expect(onEdited).toHaveBeenCalledTimes(4);
  expect(saved()).toHaveLength(0);
  expect(marks.getState()).toMatchObject({ canUndo: false, canRedo: true });
});

test("Rule: Escape cancels a tool that pdf.js is still getting ready for", async () => {
  const { marks, manager, viewer, draw } = await openPages();
  await draw();
  let drawn = () => {};
  viewer.drawn = new Promise((resolve) => { drawn = resolve; });
  const chosen = marks.setTool(text);
  const added = marks.addInView(text);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(marks.getState().tool).toBeNull();
  drawn();
  await Promise.all([chosen, added]);
  expect(manager.getMode()).toBe(AnnotationEditorType.SIGNATURE);
  expect([...manager.getEditors(0)]).toHaveLength(0);
});

test("Rule: of several marks asked for while pdf.js is still getting ready only the last goes on, and the tool stays as chosen", async () => {
  const { marks, manager, viewer, draw } = await openPages();
  await draw();
  let drawn = () => {};
  viewer.drawn = new Promise((resolve) => { drawn = resolve; });
  const asked = [text, tick, text].map((mark) => marks.addInView(mark));
  drawn();
  await Promise.all(asked);
  await settled();
  expect([...manager.getEditors(0)].map(({ editorType }) => editorType)).toEqual(["freetext"]);
  expect(marks.getState().tool).toBe(text);
  expect(manager.getMode()).toBe(AnnotationEditorType.FREETEXT);
});

test("Rule: a touch that turns into scrolling opens no text box", async () => {
  const { marks, manager, draw } = await openPages();
  const { div } = await draw();
  await marks.setTool(text);
  for (const type of ["pointerdown", "pointercancel"]) div.dispatchEvent(new PointerEvent(type, at));
  await settled();
  expect([...manager.getEditors(0)]).toHaveLength(0);
  clickOn(div);
  await vi.waitFor(() => expect([...manager.getEditors(0)]).toHaveLength(1));
});

test("Rule: right after a jump a mark waits for its page to be drawn, unless the person presses Escape or chooses again", async () => {
  const { marks, viewer, draw, saved } = await openPages();
  await draw();
  viewer.currentPageNumber = 2;
  const cancelled = marks.addInView(tick);
  await vi.waitFor(() => expect(marks.getState().tool).toBeNull());
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  const replaced = marks.addInView({ ...tick, colour: "#0000cc" });
  const added = marks.addInView(tick);
  await draw(2);
  await Promise.all([cancelled, replaced, added]);
  expect(saved()).toMatchObject([{ pageIndex: 1, color: [204, 0, 0] }]);
});

test("Rule: a mark asked for while a new zoom redraws its page waits for the page", async () => {
  const { marks, eventBus, draw, saved } = await openPages();
  const { div } = await draw();
  await marks.addInView(tick);
  const place = vi.mocked(div.getBoundingClientRect);
  const shown = div.getBoundingClientRect();
  div.hidden = true;
  place.mockReturnValue(new DOMRect());
  const added = marks.addInView(tick);
  await settled();
  expect(saved()).toHaveLength(1);
  div.hidden = false;
  place.mockReturnValue(shown);
  eventBus.dispatch("annotationeditorlayerrendered", {});
  await added;
  expect(saved().map(({ rect }) => middleOf(rect))).toEqual([[60, 120], [60, 120]]);
});

test("Rule: a text box has the look chosen for it, also when the first page was still being drawn", async () => {
  const { marks, manager, draw } = await openPages();
  const lookOfLast = () => [...manager.getEditors(0)].at(-1).propertiesToUpdate.map(([, value]: [number, unknown]) => value);
  const added = marks.addInView({ kind: "text", size: 22, colour: "#cc0000" });
  await draw();
  await added;
  expect(lookOfLast()).toEqual([22, "#cc0000"]);
  await marks.addInView({ kind: "text", size: 9, colour: "#0000cc" });
  expect(lookOfLast()).toEqual([9, "#0000cc"]);
});

test("Rule: a line is as thick as its own PDF's zoom makes it, whatever PDF was open before", async () => {
  const first = await openPages();
  first.eventBus.dispatch("scalechanging", { scale: 6 });
  await first.draw();
  const { marks, eventBus, draw } = await openPages();
  eventBus.dispatch("scalechanging", { scale: 3 });
  const { page } = await draw();
  await marks.addInView(tick);
  expect(Number(page.querySelector("[stroke-width]")!.getAttribute("stroke-width"))).toBeCloseTo(1.6 * 4);
});

test("Rule: Space on a mark opens no text box beside it", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(text);
  await settled();
  const [box] = manager.getEditors(0);
  box.editorDiv.textContent = "Ada";
  manager.commitOrRemove();
  await settled();
  press(" ");
  expect([...manager.getEditors(0)]).toEqual([box]);
});

test("Rule: Undo, Redo, Delete and Escape also work while the page on screen isn't drawn yet, on the screen and in the saved copy", async () => {
  const { marks, manager, pdf, eventBus, draw } = await openPages();
  const { page } = await draw();
  await marks.addInView(tick);
  await marks.addInView(tick);
  const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key.length === 1, bubbles: true, cancelable: true }));
  const counts = () => [page.querySelectorAll(".inkEditor").length, pdf.annotationStorage.size];
  // The reader has scrolled to a page that isn't drawn yet, and the mark still has the keyboard.
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  press(document.activeElement!, "z");
  await vi.waitFor(() => expect(counts()).toEqual([1, 1]));
  manager.getEditors(0).next().value!.div.focus();
  press(document.activeElement!, "y");
  await vi.waitFor(() => expect(counts()).toEqual([2, 2]));
  const [first, second] = manager.getEditors(0);
  first.div.focus();
  press(first.div, "Delete");
  expect(counts()).toEqual([1, 1]);
  second.div.focus();
  press(second.div, "Escape");
  expect(manager.hasSelection).toBe(false);
});

test("Rule: typed words keep their size in the saved copy, also when their page is drawn again or taken away before they are done", async () => {
  const { marks, manager, eventBus, draw, saved } = await openPages();
  const { div, remove } = await draw();
  measureLetters();
  async function type(words: string): Promise<void> {
    await marks.addInView(text);
    await settled();
    [...manager.getEditors(0)].at(-1).editorDiv.textContent = words;
  }
  const sizes = () => saved().map(({ value, rect: [left, bottom, right, top] }) => [value, Math.round(right - left), Math.round(top - bottom)]);
  // A new zoom hides the page's marks until it's drawn again, and ends the typing.
  await type("Ada");
  div.hidden = true;
  eventBus.dispatch("scalechanging", { scale: 3 });
  expect(sizes()).toEqual([["Ada", 18, 12]]);
  await marks.undo();
  expect(sizes()).toEqual([]);
  await marks.redo();
  expect(sizes()).toEqual([["Ada", 18, 12]]);
  div.hidden = false;
  await settled();
  // The reader scrolls far away while typing.
  await type("Lovelace");
  remove();
  expect(sizes()).toEqual([["Ada", 18, 12], ["Lovelace", 48, 12]]);
  expect(document.querySelectorAll("body > .annotationEditorLayer")).toHaveLength(0);
});

test("Rule: a copy made while words are being typed has them, and one Undo takes them back", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  measureLetters();
  const values = () => saved().map((copy) => copy?.value);
  await marks.addInView(text);
  await settled();
  const [box] = manager.getEditors(0);
  // With Caps Lock on, pdf.js doesn't take this for the key that saves.
  const type = (words: string) => { box.editorDiv.textContent = words; box.editorDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, bubbles: true })); };
  type("ADA");
  expect(values()).toEqual([""]);
  marks.finishEditing();
  expect(values()).toEqual(["ADA"]);
  await settled();
  box.editorDiv.blur();
  box.enterInEditMode();
  type("ADA L");
  marks.finishEditing();
  expect(values()).toEqual(["ADA L"]);
  await settled();
  await marks.undo();
  expect(values()).toEqual(["ADA"]);
  // Nothing is being typed now.
  marks.finishEditing();
  expect(values()).toEqual(["ADA"]);
});

test("Rule: typed text starts where the person clicks, and opens its box in the middle of the view from the keyboard", async () => {
  const create = vi.spyOn(AnnotationEditorLayer.prototype, "createAndAddNewEditor");
  const look = { color: "#000000", fontSize: 12 };
  for (const [more, [x, y]] of Object.entries(places) as [string, [number, number]][]) {
    const { marks, manager, draw } = await openPages(more);
    const { div } = await draw();
    await marks.setTool(text);
    clickOn(div);
    await vi.waitFor(() => expect([...manager.getEditors(0)], more).toHaveLength(1));
    // Two of pdf.js's own pixels to a point, from the corner of the page.
    expect(create.mock.lastCall, more).toEqual([{ offsetX: 2 * (x - 10), offsetY: 2 * (420 - y) }, false, look]);
    // The next click only ends the typing.
    [...manager.getEditors(0)][0].editorDiv.textContent = "Ada";
    clickOn(div);
    await settled();
    expect([...manager.getEditors(0)], more).toHaveLength(1);
  }
  const { marks, draw } = await openPages();
  await draw();
  await marks.addInView(text);
  expect(create.mock.lastCall).toEqual([{ offsetX: 100, offsetY: 600 }, true, look]);
  create.mockRestore();
});

test("Rule: a click while pdf.js is still getting ready for the tool puts it there once it is, unless the person presses Escape", async () => {
  for (const mark of [tick, signature, text]) for (const isCancelled of [false, true]) {
    const { marks, manager, viewer, draw } = await openPages();
    const { div } = await draw();
    // A click for a mark also reaches pdf.js, which may still open text boxes from the tool before.
    if (mark !== text) await marks.setTool(text);
    let drawn = () => {};
    viewer.drawn = new Promise((resolve) => { drawn = resolve; });
    const chosen = marks.setTool(mark);
    clickOn(div);
    if (isCancelled) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    // The page has moved meanwhile.
    vi.mocked(div.getBoundingClientRect).mockReturnValue(new DOMRect(500, 500, 200, 400));
    drawn();
    await chosen;
    await settled();
    const added = [...manager.getEditors(0)];
    expect(added, mark.kind).toHaveLength(isCancelled ? 0 : 1);
    if (mark !== text && !isCancelled) expectMiddleAt(added[0].serialize().rect, places[""], mark.kind);
  }
});

test("Rule: a copy or a cut is about the marks while they have the keyboard, wherever the text cursor was last, and never else", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(text);
  const [box] = manager.getEditors(0);
  const [button, dialog, pageWords] = [document.createElement("button"), document.createElement("dialog"), document.createElement("div")];
  document.body.append(button, dialog, pageWords);
  // As pdf.js's page does with its words.
  const onPageWords = vi.fn((event: Event) => event.stopPropagation());
  pageWords.addEventListener("copy", onPageWords);
  /** Whether the app took it. A browser sends it to where the text cursor was last. */
  const isTaken = (name: "copy" | "cut", cursor: Element) => {
    const event = Object.assign(new Event(name, { bubbles: true, cancelable: true }), { clipboardData: { setData: vi.fn() } });
    cursor.dispatchEvent(event);
    return event.defaultPrevented;
  };
  box.editorDiv.focus();
  box.editorDiv.textContent = "Ada";
  expect([isTaken("copy", box.editorDiv), isTaken("cut", box.editorDiv)]).toEqual([false, false]);
  manager.commitOrRemove();
  await settled();
  manager.setSelected(box);
  for (const element of [button, dialog]) {
    element.tabIndex = 0;
    element.focus();
    expect([isTaken("copy", box.div), isTaken("cut", box.div)]).toEqual([false, false]);
  }
  expect(isTaken("copy", pageWords)).toBe(false);
  expect(onPageWords).toHaveBeenCalledTimes(1);
  for (const element of [box.editorDiv, box.div]) {
    element.tabIndex = 0;
    element.focus();
    expect(isTaken("copy", pageWords)).toBe(true);
  }
  expect(onPageWords).toHaveBeenCalledTimes(1);
  expect(saved()).toHaveLength(1);
  expect(isTaken("cut", pageWords)).toBe(true);
  expect(saved()).toHaveLength(0);
  // Nothing is selected now.
  expect(isTaken("copy", document.body)).toBe(false);
});

test("Rule: a tool or a mark chosen while the PDF is still opening works once it's open", async () => {
  for (const mark of [tick, signature, text]) for (const isClick of [true, false]) {
    const { manager, draw, close } = await openPages(undefined, (marks) => { void (isClick ? marks.setTool(mark) : marks.addInView(mark)); });
    const { div } = await draw();
    if (isClick) clickOn(div);
    await settled();
    expect([...manager.getEditors(0)], `${mark.kind} ${isClick}`).toHaveLength(1);
    close();
  }
});

test("Rule: only a mark's own keys are for pdf.js, and Escape from anywhere; the rest of the window keeps them", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  const [editor] = manager.getEditors(0);
  const button = document.createElement("button");
  document.body.append(button);
  const send = (target: Element, event: Event) => { target.dispatchEvent(event); return event.defaultPrevented; };
  send(button, new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
  expect(saved()).toHaveLength(1);
  // In a dialog the browser closes the dialog with it, unless somebody else has taken the key.
  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  expect(send(dialog, new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))).toBe(false);
  expect(manager.hasSelection).toBe(true);
  send(button, new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(manager.hasSelection).toBe(false);
  editor.div.focus();
  send(editor.div, new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
  expect(saved()).toHaveLength(0);
});

test("Rule: a signature keeps its shape and the size it was given, however low, wide or turned, and fits a small page", async () => {
  /** An oval of so many points that pdf.js's rounding between them doesn't show. */
  const oval = (width: number, height: number) => {
    const points = Array.from({ length: 201 }, (_, step) => (step * Math.PI) / 100).flatMap((angle) => [((1 + Math.cos(angle)) * width) / 2, ((1 + Math.sin(angle)) * height) / 2]);
    return { edges: [Float32Array.from(points)], width, height };
  };
  /** Points its ink reaches across and down, as the reader sees the page. */
  async function placed(more: keyof typeof places, ink: ReturnType<typeof oval>, height: number) {
    const { marks, manager, draw } = await openPages(more);
    const { div } = await draw();
    await marks.setTool({ kind: "ink", ink, height, colour: "#0000cc", description: "Signature" });
    clickOn(div);
    await vi.waitFor(() => expect([...manager.getEditors(0)]).toHaveLength(1));
    const [mark] = manager.getEditors(0);
    const { paths: { points } } = mark.serialize(true);
    const reach = [0, 1].map((side) => { const places = points.flatMap((line: number[]) => line.filter((_, index) => index % 2 === side)); return Math.max(...places) - Math.min(...places); });
    return (more.endsWith("90") || more.endsWith("270") ? reach.reverse() : reach).map((points) => Math.round(points * 10) / 10);
  }
  for (const more of Object.keys(places) as (keyof typeof places)[]) {
    expect(await placed(more, oval(400, 100), 20), more).toEqual([80, 20]);
    expect(await placed(more, oval(6000, 100), 1.5), more).toEqual([90, 1.5]);
  }
  // The page is 200 points across.
  expect(await placed("", oval(400, 100), 80)).toEqual([180, 45]);
});

test("Rule: a date is written for the person, as one step to undo, and from the keyboard it's ready for the arrow keys", async () => {
  const { marks, manager, draw, undoSteps } = await openPages();
  const { div } = await draw();
  measureLetters();
  const date: NewMark = { kind: "text", size: 12, colour: "#000000", words: "12/22/2026" };
  await marks.addInView(date);
  const [placed] = manager.getEditors(0);
  expect(placed.editorDiv.textContent).toBe("12/22/2026");
  expect(marks.getState().tool).toBeNull();
  expect([placed.isSelected, placed.div.contains(document.activeElement)]).toEqual([true, true]);

  await marks.setTool(date);
  clickOn(div);
  await vi.waitFor(() => expect([...manager.getEditors(0)].map(({ editorDiv }) => editorDiv.textContent)).toEqual(["12/22/2026", "12/22/2026"]));
  expect([...manager.getEditors(0)].some((box) => box.isInEditMode())).toBe(false);
  // The next click adds another.
  expect(marks.getState().tool).toBe(date);
  expect(await undoSteps()).toBe(2);
});

test("Rule: a new color or size on several marks is one step to undo, and each gets back its own look and place", async () => {
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  await draw();
  measureLetters();
  for (const mark of [tick, { ...tick, colour: "#0000cc" }, signature, { kind: "text", size: 12, colour: "#000000", words: "Ada" }] as NewMark[]) await marks.addInView(mark);
  // At the top of the page, where larger letters have no room to grow upward.
  manager.setUpDragSession();
  manager.dragSelectedEditors(0, -1_000);
  manager.endDragSession();
  await settled();
  const looks = () => saved().map(({ color, fontSize }) => [color.join(), fontSize]);
  const places = () => saved().flatMap(({ rect }) => rect.map(Math.round));
  const before = [looks(), places()];
  manager.selectAll();
  marks.restyleSelected({ colour: "#00cc00" });
  await settled();
  const green = [["0,204,0", undefined], ["0,204,0", undefined], ["0,204,0", undefined], ["0,204,0", 12]];
  expect(looks()).toEqual(green);
  marks.restyleSelected({ textSize: 18 });
  await settled();
  expect(looks()).toEqual([...green.slice(0, 3), ["0,204,0", 18]]);
  await marks.undo();
  expect(looks()).toEqual(green);
  await marks.undo();
  expect([looks(), places()]).toEqual(before);
  await marks.redo();
  expect(looks()).toEqual(green);

  // The color it has already, and a text size for a shape, change nothing, so there is still something to redo.
  marks.restyleSelected({ colour: "#00cc00" });
  manager.setSelected([...manager.getEditors(0)][0]);
  marks.restyleSelected({ textSize: 9 });
  // With nothing selected pdf.js would take it for the look of every later mark.
  const change = vi.spyOn(manager, "updateParams");
  manager.unselectAll();
  marks.restyleSelected({ colour: "#cc0000" });
  expect(change).not.toHaveBeenCalled();
  await settled();
  expect(marks.getState().canRedo).toBe(true);
  expect(await undoSteps()).toBe(6);
});

test("Rule: a mark that is dragged beside itself adds no other, though its page gets the click", async () => {
  const { marks, manager, draw } = await openPages();
  const { div } = await draw();
  await marks.setTool(tick);
  clickOn(div);
  await vi.waitFor(() => expect([...manager.getEditors(0)]).toHaveLength(1));
  const press = (target: Element) => target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  press([...manager.getEditors(0)][0].div);
  clickOn(div);
  await settled();
  expect([...manager.getEditors(0)]).toHaveLength(1);
  press(div);
  clickOn(div);
  await vi.waitFor(() => expect([...manager.getEditors(0)]).toHaveLength(2));
});
