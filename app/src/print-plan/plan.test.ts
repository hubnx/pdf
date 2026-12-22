import { expect, test, vi } from "vitest";
import type { LoadedPdfDocument, LoadedPdfPage } from "../document/pdf-loader.ts";
import { expandPageSelection } from "../placement/page-selection.ts";
import { buildPrintPlan } from "./plan.ts";

function fakePage(pageNumber: number, viewport = { width: 612, height: 792, rotation: 0 }) {
  return {
    pageNumber,
    getViewport: vi.fn<LoadedPdfPage["getViewport"]>(() => ({ ...viewport, scale: 1, transform: [1, 0, 0, -1, 0, viewport.height] })),
    render: vi.fn(),
    getAnnotations: vi.fn(),
    getTextItems: vi.fn(),
  } satisfies LoadedPdfPage;
}

test("only the expanded selection is measured once at scale one without painting or closing the document", async () => {
  const pageNumbers = expandPageSelection({
    target: { mode: "chosen", expression: "1-3, 5" }, totalPages: 5,
  });
  const pages = pageNumbers.map(pageNumber => fakePage(pageNumber));
  const document = {
    getPage: vi.fn(async (pageNumber: number) => {
      const page = pages.find(page => page.pageNumber === pageNumber);
      if (!page) throw new Error("Unexpected page lookup");
      return page;
    }),
    destroy: vi.fn(),
  };

  const plan = await buildPrintPlan({ document, pageNumbers });

  expect(document.getPage.mock.calls).toEqual([[1], [2], [3], [5]]);
  expect(plan.pages.map(page => page.pageNumber)).toEqual([1, 2, 3, 5]);
  for (const page of pages) {
    expect(page.getViewport.mock.calls).toStrictEqual([[{ scale: 1 }]]);
    expect(page.render).not.toHaveBeenCalled();
  }
  expect(document.destroy).not.toHaveBeenCalled();
});

test("each entry is measured before the next lookup, even for repeated page numbers", async () => {
  const first = fakePage(2);
  const second = fakePage(2);
  const getPage = vi.fn<LoadedPdfDocument["getPage"]>()
    .mockResolvedValueOnce(first)
    .mockImplementationOnce(async () => {
      expect(first.getViewport).toHaveBeenCalledOnce();
      return second;
    });

  const plan = await buildPrintPlan({ document: { getPage }, pageNumbers: [2, 2] });
  expect(getPage.mock.calls).toEqual([[2], [2]]);
  expect(second.getViewport).toHaveBeenCalledOnce();
  expect(plan.pages.map(page => page.pageNumber)).toEqual([2, 2]);
});

test("mixed sizes keep their own print rules through JSON without rotating landscape Letter twice", async () => {
  const getPage = vi.fn<LoadedPdfDocument["getPage"]>()
    .mockResolvedValueOnce(fakePage(3))
    .mockResolvedValueOnce(fakePage(1, { width: 792, height: 612, rotation: 90 }))
    .mockResolvedValueOnce(fakePage(2, { width: 360, height: 504, rotation: 0 }));

  const plan = await buildPrintPlan({ document: { getPage }, pageNumbers: [3, 1, 2] });

  expect(getPage.mock.calls).toEqual([[3], [1], [2]]);
  expect(plan).toStrictEqual({
    pages: [
      { pageNumber: 3, style: {
        widthInches: 8.5, heightInches: 11, orientation: "portrait",
        cssPageRule: "@page { size: 8.5in 11in; margin: 0; }",
      } },
      { pageNumber: 1, style: {
        widthInches: 11, heightInches: 8.5, orientation: "landscape",
        cssPageRule: "@page { size: 11in 8.5in; margin: 0; }",
      } },
      { pageNumber: 2, style: {
        widthInches: 5, heightInches: 7, orientation: "portrait",
        cssPageRule: "@page { size: 5in 7in; margin: 0; }",
      } },
    ],
  });
  expect(JSON.parse(JSON.stringify(plan))).toStrictEqual(plan);
});

test("an empty selection rejects before reading any page", async () => {
  const getPage = vi.fn<LoadedPdfDocument["getPage"]>();
  await expect(buildPrintPlan({ document: { getPage }, pageNumbers: [] })).rejects.toThrow(RangeError);
  expect(getPage).not.toHaveBeenCalled();
});

test("a failed middle lookup rejects the whole plan before any later page is requested", async () => {
  const failure = new Error("Page unavailable");
  const getPage = vi.fn<LoadedPdfDocument["getPage"]>()
    .mockResolvedValueOnce(fakePage(1))
    .mockRejectedValueOnce(failure);

  await expect(buildPrintPlan({ document: { getPage }, pageNumbers: [1, 2, 3] })).rejects.toBe(failure);
  expect(getPage.mock.calls).toEqual([[1], [2]]);
});
