// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from "vitest";
import { AnnotationEditorType, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { form } from "../document/form-fixture.ts";
import { makeToolbar } from "../reader/toolbar.ts";
import { settled, signature, text, tick } from "./marks-fixture.ts";
import { showPages, type PageView } from "./page-view.ts";

// Use the PDF directly, without starting a browser worker.
vi.mock("../document/pdf-loader.ts", () => ({ pdfjsDocumentOf: (pdf: unknown) => pdf }));

const options = { bubbles: true, cancelable: true };
function touch(target: Element, type: string, span: number, x = 150, y = 200) {
  const touches = [x - span / 2, x + span / 2].map((clientX, identifier) => ({ identifier, clientX, clientY: y, screenX: clientX, screenY: y }));
  return fingers(target, type, touches);
}
function fingers(target: Element, type: string, touches: object[]) {
  return target.dispatchEvent(Object.assign(new Event(type, options), { touches, changedTouches: touches }));
}

async function pages(data = form(), width = 320) {
  const task = getDocument({ data, verbosity: 0 });
  onTestFinished(() => task.destroy());
  const pdf = await task.promise;
  const container = document.createElement("div");
  document.body.append(container);
  const opened = vi.spyOn(PDFViewer.prototype, "setDocument");
  onTestFinished(() => { vi.restoreAllMocks(); });
  let view: PageView;
  const { toolbar, show } = makeToolbar({ ownerDocument: document, pageCount: pdf.numPages, getView: () => view, onSave() {}, onShare() {} });
  view = showPages({ container, document: pdf as never, label: "Pages", onChange: show, onMarksChange() {}, onEdited() {}, onExternalLink() {} });
  const scroller = container.querySelector<HTMLElement>(".page-scroller")!;
  onTestFinished(() => { if (scroller.isConnected) view.destroy(); container.remove(); });
  // Supply the missing layout, with a toolbar 60 pixels above the pages.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get() { return this.classList.contains("page") ? scroller : null; } });
  onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, "offsetParent"); });
  Object.defineProperty(scroller, "clientWidth", { value: width, configurable: true });
  scroller.getBoundingClientRect = () => new DOMRect(0, 60, scroller.clientWidth, scroller.clientHeight);
  const viewer = opened.mock.instances[0] as PDFViewer;
  const page = await viewer.firstPagePromise;
  const manager = viewer._layerProperties.annotationEditorUIManager;
  const start = (span = 100) => {
    // pdf.js uses the first movement to distinguish a pinch from a pan.
    touch(scroller, "touchstart", span);
    touch(scroller, "touchmove", span + 40);
  };
  const move = (span: number, x?: number, y?: number) => touch(scroller, "touchmove", span, x, y);
  async function draw() {
    // Skip painting pixels. pdf.js builds the mark layer and handles its events as usual.
    vi.spyOn(page, "render").mockReturnValue({ promise: Promise.resolve() } as never);
    await viewer.getPageView(0).draw();
    const layer = scroller.querySelector<HTMLElement>(".annotationEditorLayer")!;
    layer.getBoundingClientRect = () => new DOMRect(0, 60, 280, 280);
    return layer;
  }
  return { view, viewer, pdf, manager, draw, scroller, list: toolbar.querySelector("select")!, start, move };
}

test("Rule: fingers parting by half enlarge the page by half around their midpoint as it moves", async () => {
  const { view, viewer, scroller, start, move } = await pages();
  const update = vi.spyOn(viewer, "updateScale");
  view.setZoom(1);
  start(100);
  move(150, 140, 180);
  expect(view.getState().zoom).toBe(1.5);
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ drawingDelay: 400 }));
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([85, 90]);
});

async function letterPages(width: number) {
  const letter = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>";
  const opened = await pages(form({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R 6 0 R 7 0 R 8 0 R] /Count 6 >>",
    3: letter, 4: letter, 5: letter, 6: letter, 7: letter, 8: letter,
  }), width);
  const { viewer, scroller } = opened;
  await viewer.pagesPromise;
  // Lay out the stack at its current scale without painting canvases.
  vi.spyOn(viewer.renderingQueue!, "renderHighestPriority").mockImplementation(() => {});
  const border = 9;
  const last = viewer.getPageView(viewer.pagesCount - 1);
  let left = 0, top = 0;
  Object.defineProperties(scroller, {
    clientHeight: { value: 320 },
    scrollWidth: { get: () => Math.max(width, last.width + 2 * border) },
    scrollHeight: { get: () => last.div.offsetTop + last.height + 2 * border },
    scrollLeft: { get: () => left, set: (x) => { left = Math.max(0, Math.min(x, scroller.scrollWidth - width)); } },
    scrollTop: { get: () => top, set: (y) => { top = Math.max(0, Math.min(y, scroller.scrollHeight - scroller.clientHeight)); } },
  });
  for (let index = 0; index < viewer.pagesCount; index++) {
    const page = viewer.getPageView(index);
    Object.defineProperties(page.div, {
      clientWidth: { get: () => page.width },
      clientHeight: { get: () => page.height },
      clientLeft: { value: border }, clientTop: { value: border },
      offsetLeft: { get: () => Math.max(0, (width - page.width) / 2 - border) },
      offsetTop: { get: () => 1 + index * (page.height + 11) },
    });
  }
  viewer.update();
  function trackPoint(pageNumber: number, x: number, y: number) {
    const page = viewer.getPageView(pageNumber - 1);
    const pageLeft = () => page.div.offsetLeft + page.div.clientLeft - scroller.scrollLeft;
    const pageTop = () => page.div.offsetTop + page.div.clientTop - scroller.scrollTop;
    const point = page.getPagePoint(x - pageLeft(), y - pageTop());
    return () => {
      const [across, down] = page.viewport.convertToViewportPoint(...point);
      expect(Math.abs(across + pageLeft() - x)).toBeLessThan(1);
      expect(Math.abs(down + pageTop() - y)).toBeLessThan(1);
    };
  }
  return { ...opened, trackPoint };
}

test.each([60, 330])("Rule: spreading vertically at x=%i on a centered page keeps the field under the midpoint", async (x) => {
  const { scroller, view, trackPoint } = await letterPages(390);
  expect(view.getState().namedZoom).toBe("automatic");
  const expectSamePoint = trackPoint(1, x, 160);
  const middle = scroller.getBoundingClientRect().top + 160;
  for (const span of [60, 100, 110, 150, 200, 250, 300]) {
    fingers(scroller, span === 60 ? "touchstart" : "touchmove", [middle - span / 2, middle + span / 2].map((y, identifier) =>
      ({ identifier, clientX: x, clientY: y, screenX: x, screenY: y })));
    expectSamePoint();
  }
  expect(view.getState().zoom).toBe(2.14);
});

test.each([
  { when: "on the first move", before: [], pan: 140, spread: 150, zoom: 0.51 },
  { when: "at the lower zoom limit", before: [60, 50], pan: 40, spread: 80, zoom: 0.5 },
])("Rule: panning $when keeps the same point on page 6 under the fingers", async ({ before, pan, spread, zoom }) => {
  const { viewer, scroller, view, move, trackPoint } = await letterPages(320);
  const sixth = viewer.getPageView(5);
  scroller.scrollTop = sixth.div.offsetTop + 60;
  viewer.update();
  expect(view.getState()).toMatchObject({ currentPage: 6, namedZoom: "automatic" });
  const expectSamePoint = trackPoint(6, 150, 140);
  touch(scroller, "touchstart", 100);
  for (const span of before) move(span);
  move(pan, 149);
  move(spread);
  expect(view.getState()).toMatchObject({ currentPage: 6, zoom });
  expectSamePoint();
});

test("Rule: tiny steps smaller than half a percent add up", async () => {
  const { view, start, move } = await pages();
  view.setZoom(0.25);
  start(400);
  for (let span = 445; span <= 480; span += 5) move(span);
  expect(view.getState().zoom).toBe(0.3);
});

test("Rule: a pinch stops at 25% and 400% and reverses immediately", async () => {
  const { view, start, move } = await pages();
  view.setZoom(1);
  start();
  move(500);
  expect(view.getState().zoom).toBe(4);
  move(250);
  expect(view.getState().zoom).toBe(2);
  move(20);
  expect(view.getState().zoom).toBe(0.25);
});

test("Rule: moving both fingers together scrolls without changing zoom", async () => {
  const { view, scroller } = await pages();
  const before = view.getState();
  touch(scroller, "touchstart", 100);
  touch(scroller, "touchmove", 100, 120, 180);
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([30, 20]);
  expect(view.getState()).toEqual(before);
});

function watchResize() {
  let resize: () => void;
  vi.stubGlobal("ResizeObserver", class extends ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      resize = () => callback([], this);
    }
  });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  return () => resize();
}

test.each(["FitV", "FitBV"])("Rule: a %s link still fits the page height after rotation", async (name) => {
  const resize = watchResize();
  const { viewer, scroller, view } = await pages();
  Object.defineProperty(scroller, "clientHeight", { value: 405, configurable: true });
  viewer.scrollPageIntoView({ pageNumber: 1, destArray: [null, { name }, 0] });
  expect(view.getState().zoom).toBeCloseTo(1.5);
  Object.defineProperty(scroller, "clientHeight", { value: 205 });
  resize();
  expect(view.getState().zoom).toBeCloseTo(0.75);
});

test("Rule: the list shows the pinch percent until a named zoom fits the pages again", async () => {
  const resize = watchResize();
  const { view, list, start, move, scroller } = await pages();
  expect(list.value).toBe("automatic");
  start();
  move(150);
  expect(list.selectedOptions[0]?.textContent).toBe("158%");
  fingers(scroller, "touchend", []);
  Object.defineProperty(scroller, "clientWidth", { value: 440 });
  resize();
  expect(view.getState().zoom).toBe(1.58);
  list.value = "fit-width";
  list.dispatchEvent(new Event("change"));
  expect(view.getState().zoom).toBeCloseTo(1.5);
  Object.defineProperty(scroller, "clientWidth", { value: 320 });
  resize();
  expect(view.getState().zoom).toBeCloseTo(1.05);
  expect(list.value).toBe("fit-width");
  // The name changes even when pdf.js rounds the whole pinch away.
  start(100);
  move(100.25);
  fingers(scroller, "touchend", []);
  expect(list.selectedOptions[0]?.textContent).toBe("105%");
});

async function typing() {
  const resize = watchResize();
  const opened = await pages();
  const { view, draw, scroller } = opened;
  const layer = await draw();
  const setZoom = vi.spyOn(PDFViewer.prototype, "currentScaleValue", "set");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => { vi.useRealTimers(); });
  async function openBox() {
    await view.marks.addInView(text);
    const box = [...layer.querySelectorAll<HTMLElement>(".freeTextEditor .internal")].at(-1)!;
    box.focus();
    return box;
  }
  const turn = (width: number) => { Object.defineProperty(scroller, "clientWidth", { value: width }); resize(); };
  return { ...opened, layer, setZoom, openBox, turn, zoom: () => view.getState().zoom };
}

test("Rule: a text box stays open while a phone's keyboard changes the window, and a new width waits for the end of the typing", async () => {
  const { layer, setZoom, openBox, turn, zoom } = await typing();
  const box = await openBox();
  const before = zoom();
  for (const width of [320, 400, 440]) turn(width);
  await vi.advanceTimersByTimeAsync(5000);
  expect(layer.contains(box)).toBe(true);
  expect(setZoom).not.toHaveBeenCalled();
  box.textContent = "Ada";
  box.blur();
  await vi.advanceTimersByTimeAsync(5000);
  expect(setZoom).toHaveBeenCalledTimes(1);
  expect(zoom()).toBeGreaterThan(before);
  expect(box.textContent).toBe("Ada");
  // A mark that is only selected has the focus too, and holds nothing up.
  box.closest<HTMLElement>(".freeTextEditor")!.focus();
  turn(320);
  expect(zoom()).toBe(before);
});

test("Rule: the tap that leaves an empty text box can open the next one, and a new width takes neither away", async () => {
  const { layer, setZoom, openBox, turn } = await typing();
  let box = await openBox();
  turn(440);
  for (const wait of [399, 250, 1]) {
    await vi.advanceTimersByTimeAsync(wait);
    box.blur();
    await vi.advanceTimersByTimeAsync(300);
    // The keyboard goes and comes back.
    turn(440);
    box = await openBox();
  }
  await vi.advanceTimersByTimeAsync(5000);
  expect(layer.contains(box)).toBe(true);
  expect(setZoom).not.toHaveBeenCalled();
});

test("Rule: a new width doesn't wait for a text box that is gone", async () => {
  const { setZoom, openBox, turn } = await typing();
  const box = await openBox();
  turn(440);
  box.closest(".freeTextEditor")!.remove();
  await vi.advanceTimersByTimeAsync(800);
  expect(setZoom).toHaveBeenCalledTimes(1);
});

test("Rule: closing the PDF ends the wait for the end of the typing", async () => {
  const { view, openBox, turn } = await typing();
  await openBox();
  turn(440);
  view.destroy();
  expect(vi.getTimerCount()).toBe(0);
});

test("Rule: closing the PDF removes even the listeners for a pinch in progress", async () => {
  const { view, scroller, move } = await pages();
  expect(touch(scroller, "touchstart", 100)).toBe(false);
  view.destroy();
  expect(move(150)).toBe(true);
  expect(touch(scroller, "touchstart", 100)).toBe(true);
});

function pointer(target: Element, type: string, pointerId = 1, clientX = 100) {
  const event = new PointerEvent(type, { ...options, pointerType: "touch", isPrimary: pointerId === 1, pointerId, clientX, clientY: 200, screenX: clientX });
  Object.defineProperties(event, { offsetX: { value: clientX }, offsetY: { value: 140 } });
  target.dispatchEvent(event);
}

function pinchOn(target: Element, scroller: Element, firstUp = 1, beforeSecond?: () => void) {
  pointer(target, "pointerdown");
  expect(fingers(target, "touchstart", [{ identifier: 0 }])).toBe(true);
  beforeSecond?.();
  pointer(scroller, "pointerdown", 2);
  touch(scroller, "touchstart", 100);
  pointer(target, "pointermove", 1, 80);
  touch(target, "touchmove", 150);
  touch(target, "touchmove", 200);
  const lift = (id: number) => pointer(id === 1 ? target : scroller, "pointerup", id);
  lift(firstUp);
  fingers(scroller, "touchend", [{ identifier: 2 - firstUp }]);
  lift(3 - firstUp);
  fingers(target, "touchend", []);
  pointer(target, "click");
}

test.each([
  ["text", text], ["date", { ...text, words: "24 Dec" }], ["tick", tick], ["signature", signature],
] as const)("Rule: a pinch leaves no %s and the next tap makes one", async (_, mark) => {
  const { view, draw, scroller } = await pages();
  const layer = await draw();
  await view.marks.setTool(mark);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => { vi.useRealTimers(); });
  pinchOn(layer, scroller, mark === text ? 1 : 2);
  await vi.advanceTimersByTimeAsync(10);
  // With no layout the viewer can't see which page to repaint.
  if (layer.hidden) await draw();
  expect(layer.hidden).toBe(false);
  expect(view.getState().zoom).toBe(2.1);
  expect(layer.children).toHaveLength(0);
  expect(view.marks.getState().tool).toBe(mark);
  for (const type of ["pointerdown", "pointerup", "click"]) pointer(layer, type);
  await vi.advanceTimersByTimeAsync(10);
  expect(layer.children).toHaveLength(1);
  // A delayed repaint can remove the text box while the person is about to type.
  await vi.advanceTimersByTimeAsync(400);
  expect(layer.children).toHaveLength(1);
});

test.each(["drag", "resize"])("Rule: a pinch after starting to %s a signature keeps its saved position and size", async (action) => {
  const { view, draw, scroller, manager, pdf } = await pages();
  await draw();
  await view.marks.addInView(signature);
  await settled();
  const mark = manager.firstSelectedEditor;
  const before: number[] = mark.getPDFRect();
  const target = action === "drag" ? mark.div : mark.div.querySelector(".resizer.bottomRight");
  pinchOn(target, scroller, 2, () => {
    pointer(target, "pointermove", 1, 106);
    expect(mark.getPDFRect()).not.toEqual(before);
  });
  view.marks.finishEditing();
  const saved = getDocument({ data: await pdf.saveDocument(), verbosity: 0 });
  onTestFinished(() => saved.destroy());
  const page = await (await saved.promise).getPage(1);
  const marks = (await page.getAnnotations()).filter(({ subtype }) => subtype !== "Widget");
  expect(marks.map(({ rect }) => rect)).toEqual([before.map((side) => expect.closeTo(side))]);
  await view.marks.undo();
  expect([...manager.getEditors(0)]).toHaveLength(0);
});

test("Rule: a pinch on a mark neither moves it nor selects it", async () => {
  const { view, draw, scroller, manager } = await pages();
  await draw();
  await view.marks.addInView(tick);
  await settled();
  const mark = manager.firstSelectedEditor;
  const before = mark.getPDFRect();
  pinchOn(mark.div, scroller);
  expect(mark.getPDFRect()).toEqual(before);
  await draw();
  await view.marks.addInView(signature);
  const other = manager.firstSelectedEditor;
  pinchOn(mark.div, scroller);
  expect(manager.firstSelectedEditor?.id).toBe(other.id);
  manager.unselectAll();
  await draw();
  pinchOn(mark.div, scroller);
  expect(manager.hasSelection).toBe(false);
});

test("Rule: a drawing begun by the first finger ends without a stray line", async () => {
  const { draw, manager } = await pages();
  const layer = await draw();
  await manager.updateMode(AnnotationEditorType.INK);
  pointer(layer, "pointerdown");
  pointer(layer, "pointermove", 1, 110);
  expect(layer.parentElement!.querySelector(".draw")).not.toBeNull();
  touch(layer, "touchstart", 100);
  pointer(layer, "pointerup");
  manager.unselectAll();
  expect([...manager.getEditors(0)]).toHaveLength(0);
  expect(layer.parentElement!.querySelector(".draw")).toBeNull();
});

test.each([1, 8])("Rule: a pinch keeps only the completed ink stroke after moving the finger %i time(s) on the next", async (moves) => {
  const { draw, manager, scroller } = await pages();
  const layer = await draw();
  await manager.updateMode(AnnotationEditorType.INK);
  pointer(layer, "pointerdown", 1, 20);
  pointer(layer, "pointermove", 1, 40);
  pointer(layer, "pointerup", 1, 60);
  pinchOn(layer, scroller, 1, () => {
    for (let i = 1; i <= moves; i++) pointer(layer, "pointermove", 1, 100 + 10 * i);
  });
  manager.unselectAll();
  const editors = [...manager.getEditors(0)];
  expect(editors).toHaveLength(1);
  const stroke = editors[0].serialize(true);
  expect(stroke.paths.points).toHaveLength(1);
  expect(stroke.rect[2]).toBeLessThan(50);
});
