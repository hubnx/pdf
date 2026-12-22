// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import type { LoadedPdfDocument, LoadedPdfPage } from "../document/pdf-loader.ts";
import { CanvasContextUnavailableError, computePrintPageStyle, createPageRenderer } from "./page-renderer.ts";

function makeCanvas() {
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  return canvas;
}

function setup() {
  const render = vi.fn<LoadedPdfPage["render"]>(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const page: LoadedPdfPage = {
    pageNumber: 1, render, getAnnotations: vi.fn(), getTextItems: vi.fn(),
    getViewport: ({ scale, rotation = 0 }) => ({
      width: 101 * scale, height: 203 * scale, scale, rotation, transform: [scale, 0, 0, -scale, 0, 203 * scale],
    }),
  };
  const getPage = vi.fn<LoadedPdfDocument["getPage"]>().mockResolvedValue(page);
  const renderer = createPageRenderer({ document: {
    pageCount: 1, getPage, getOutline: vi.fn(), resolveDestinationPageNumber: vi.fn(),
    saveBytes: vi.fn(), destroy: vi.fn(),
  } });
  const options = { pageNumber: 1, canvas: makeCanvas(), scale: 1 };
  return { ...renderer, render, getPage, page, options };
}

function pendingRender(error: Error = new DOMException("Cancelled", "RenderingCancelledException")) {
  let rejectRender: (error: Error) => void;
  const promise = new Promise<void>((_, reject) => { rejectRender = reject; });
  return { promise, cancel: vi.fn(() => rejectRender(error)) };
}

test.each([[2, 2], [0.5, 1], [5, 4]])("pixel ratio %s keeps CSS sizes logical", async (devicePixelRatio, ratio) => {
  const { renderPage, options, render } = setup();
  const { canvas } = options;
  const result = await renderPage({ ...options, scale: 1.25, devicePixelRatio });
  expect(result).toEqual({ width: 126.25, height: 253.75, cancelled: false });
  expect([canvas.width, canvas.height]).toEqual([Math.round(126.25 * ratio), Math.round(253.75 * ratio)]);
  expect([canvas.style.width, canvas.style.height]).toEqual(["126.25px", "253.75px"]);
  expect(render).toHaveBeenCalledWith(expect.objectContaining({ scale: 1.25, transform: [ratio, 0, 0, ratio, 0, 0] }));
});

test("a new render on the same canvas cancels the earlier task first", async () => {
  const { renderPage, options, render } = setup();
  const task = pendingRender();
  render.mockReturnValueOnce(task);
  const first = renderPage(options);
  await Promise.resolve();
  const second = renderPage({ ...options, scale: 2 });
  expect(task.cancel).toHaveBeenCalledOnce();
  expect(await first).toEqual({ width: 101, height: 203, cancelled: true });
  expect(await second).toEqual({ width: 202, height: 406, cancelled: false });
});

test("a superseded page lookup cannot resize or paint the canvas", async () => {
  const { renderPage, options, render, getPage, page } = setup();
  let finishLookup!: () => void;
  getPage.mockReturnValueOnce(new Promise(resolve => { finishLookup = () => resolve(page); }));
  const first = renderPage(options);
  const second = await renderPage({ ...options, scale: 2 });
  finishLookup();
  expect((await first).cancelled).toBe(true);
  expect(second.cancelled).toBe(false);
  expect(render).toHaveBeenCalledOnce();
  expect(options.canvas.width).toBe(202);
});

test("different canvases render independently and cancelAll stops both without masking failures", async () => {
  const { renderPage, options, render, cancelAll } = setup();
  const failure = new Error("Drawing failed");
  const first = pendingRender();
  const second = pendingRender(failure);
  render.mockReturnValueOnce(first).mockReturnValueOnce(second);
  const one = renderPage(options);
  const two = renderPage({ ...options, canvas: makeCanvas() });
  await Promise.resolve();
  expect(first.cancel).not.toHaveBeenCalled();
  cancelAll();
  expect((await one).cancelled).toBe(true);
  await expect(two).rejects.toBe(failure);
});

test("a missing 2D context fails loudly", async () => {
  const { renderPage, options } = setup();
  vi.mocked(options.canvas.getContext).mockReturnValue(null);
  await expect(renderPage(options)).rejects.toThrow(CanvasContextUnavailableError);
});

test("print metrics swap Letter dimensions only at 90 and 270 degrees", () => {
  const letter = { pageWidthPoints: 612, pageHeightPoints: 792 };
  for (const rotation of [90, 270] as const) {
    expect(computePrintPageStyle({ ...letter, rotation })).toEqual({
      widthInches: 11, heightInches: 8.5, orientation: "landscape", cssPageRule: "@page { size: 11in 8.5in; margin: 0; }",
    });
  }
  for (const rotation of [0, 180] as const) {
    expect(computePrintPageStyle({ ...letter, rotation })).toMatchObject({
      widthInches: 8.5, heightInches: 11, orientation: "portrait",
    });
  }
});
