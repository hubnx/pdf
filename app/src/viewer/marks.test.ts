// @vitest-environment happy-dom
import { AnnotationEditorLayer, AnnotationEditorType } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, PDFPageView } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { expect, onTestFinished, test, vi } from "vitest";
import { middleOf, openPages, text, tick } from "./marks-fixture.ts";
import type { NewMark } from "./marks.ts";
import { shapeNames } from "./shapes.ts";

/** pdf.js moves the keyboard and puts its buttons beside a mark a moment later. */
const settled = () => new Promise((resolve) => { setTimeout(resolve); });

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
const edges = [new Float32Array([0, 0, 10, 0, 10, 10, 0, 10, 0, 0])];
const signature: NewMark = { kind: "ink", ink: { edges, width: 10, height: 10 }, height: 20, colour: "#0000cc", description: "Signature" };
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

test("Rule: Undo and Redo are there when there is something to undo, and a page that comes back adds no step", async () => {
  const { marks, draw, saved, undoSteps } = await openPages();
  const page = await draw();
  expect(marks.getState()).toMatchObject({ canUndo: false, canRedo: false });
  await marks.addInView(tick);
  await marks.addInView(tick);
  expect(marks.getState()).toMatchObject({ canUndo: true, canRedo: false });
  page.remove();
  await draw();
  expect(saved()).toHaveLength(2);
  expect(undoSteps()).toBe(2);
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

test("Rule: Undo, Redo and Delete wait for the page on screen, so that a mark is never gone from the screen and still in the saved copy", async () => {
  const { marks, manager, pdf, eventBus, draw } = await openPages();
  const { page } = await draw();
  await marks.addInView(tick);
  await marks.addInView(tick);
  const [first, last] = manager.getEditors(0);
  const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key === "z", bubbles: true, cancelable: true }));
  const counts = () => [page.querySelectorAll(".inkEditor").length, pdf.annotationStorage.size];
  expect(document.activeElement).toBe(last.div);
  // The reader has scrolled to a page that isn't drawn yet, and the mark still has the keyboard.
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  press(last.div, "z");
  press(last.div, "Delete");
  marks.undo();
  expect(counts()).toEqual([2, 2]);
  await draw(2);
  press(last.div, "z");
  expect(counts()).toEqual([1, 1]);
  marks.redo();
  expect(counts()).toEqual([2, 2]);
  first.div.focus();
  press(first.div, "Delete");
  expect(counts()).toEqual([1, 1]);
});

test("Rule: typed words keep their size in the saved copy, also when their page is drawn again or taken away before they are done", async () => {
  const { marks, manager, eventBus, draw, saved } = await openPages();
  const { div, remove } = await draw();
  /** Half as wide as high, as a browser's letters are, and without a size on a page that isn't shown. */
  const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (!this.isConnected || this.closest("[hidden]")) return new DOMRect();
    const [, points] = /^calc\((\d+)px/.exec(this.querySelector<HTMLElement>(".internal")?.style.fontSize ?? "") ?? [];
    const scale = Number(this.closest<HTMLElement>(".annotationEditorLayer")?.style.getPropertyValue("--total-scale-factor"));
    return new DOMRect(0, 0, (this.textContent.length * Number(points) * scale) / 2, Number(points) * scale);
  });
  onTestFinished(() => measure.mockRestore());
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
  marks.undo();
  expect(sizes()).toEqual([]);
  marks.redo();
  expect(sizes()).toEqual([["Ada", 18, 12]]);
  div.hidden = false;
  await settled();
  // The reader scrolls far away while typing.
  await type("Lovelace");
  remove();
  expect(sizes()).toEqual([["Ada", 18, 12], ["Lovelace", 48, 12]]);
  expect(document.querySelectorAll("body > .annotationEditorLayer")).toHaveLength(0);
});

test("Rule: only marks are pasted on a page, as one step to undo, and the pasted mark has the keyboard", async () => {
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  await draw();
  await marks.addInView(tick);
  const copied = JSON.stringify([[...manager.getEditors(0)][0].serialize(true)]);
  const paste = (type: string, target: Element = document.body) => {
    const items = [{ type, getAsFile: () => new File([], "photo.png", { type }) }];
    const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { types: [type], items, getData: () => copied } });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const field = document.createElement("input");
  document.body.append(field);
  expect(paste("image/png")).toBe(false);
  expect(paste("application/pdfjs", field)).toBe(false);
  expect(paste("application/pdfjs")).toBe(true);
  await vi.waitFor(() => expect(saved()).toHaveLength(2));
  await vi.waitFor(() => expect(document.activeElement).toBe([...manager.getEditors(0)][1].div));
  expect(undoSteps()).toBe(2);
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

test("Rule: only a mark's own keys, copy and cut are for pdf.js, and Escape from anywhere; the rest of the window keeps them", async () => {
  const { marks, manager, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  const [editor] = manager.getEditors(0);
  const button = document.createElement("button");
  document.body.append(button);
  const send = (target: Element, event: Event) => { target.dispatchEvent(event); return event.defaultPrevented; };
  const copy = () => Object.assign(new Event("copy", { bubbles: true, cancelable: true }), { clipboardData: { setData: vi.fn() } });
  expect(send(button, copy())).toBe(false);
  expect(send(editor.div, copy())).toBe(true);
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
