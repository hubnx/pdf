import { expect, test, vi } from "vitest";
import * as pageSelection from "../placement/page-selection.ts";
import { previewPrintSelection } from "./selection.ts";

test("the initial preview includes every physical page", () => {
  expect(previewPrintSelection({ pageCount: 5 })).toEqual({
    kind: "ready", pageNumbers: [1, 2, 3, 4, 5], count: 5,
  });
});

test("current page selects only the supplied one-based page number", () => {
  expect(previewPrintSelection({ pageCount: 5, choice: { mode: "one", pageNumber: 4 } })).toEqual({
    kind: "ready", pageNumbers: [4], count: 1,
  });
});

test("odd and even count physical pages starting at one", () => {
  expect(previewPrintSelection({ pageCount: 5, choice: { mode: "odd" } })).toEqual({
    kind: "ready", pageNumbers: [1, 3, 5], count: 3,
  });
  expect(previewPrintSelection({ pageCount: 5, choice: { mode: "even" } })).toEqual({
    kind: "ready", pageNumbers: [2, 4], count: 2,
  });
});

test("typed ranges include both endpoints and skip unselected pages", () => {
  const choice = { mode: "chosen", expression: "1-3, 5" } as const;
  expect(previewPrintSelection({ pageCount: 6, choice })).toEqual({
    kind: "ready", pageNumbers: [1, 2, 3, 5], count: 4,
  });
});

test("spaced, overlapping ranges count each page once in document order", () => {
  const choice = { mode: "chosen", expression: " 6, 3 - 4, 1-3, 2 " } as const;
  expect(previewPrintSelection({ pageCount: 6, choice })).toEqual({
    kind: "ready", pageNumbers: [1, 2, 3, 4, 6], count: 5,
  });
});

test.each(["", "   ", "0", "4-2", "6", "1-3, 6"])(
  "invalid edit %j disables printing without returning previous or partial pages",
  (expression) => {
    const pageCount = 5;
    expect(previewPrintSelection({ pageCount, choice: { mode: "odd" } }).kind).toBe("ready");
    expect(previewPrintSelection({ pageCount, choice: { mode: "chosen", expression } })).toStrictEqual({
      kind: "invalid", code: "INVALID_PAGE_SELECTION",
    });
  },
);

test("choosing even on a one-page PDF disables printing after the initial preview", () => {
  expect(previewPrintSelection({ pageCount: 1 }).kind).toBe("ready");
  expect(previewPrintSelection({ pageCount: 1, choice: { mode: "even" } })).toStrictEqual({
    kind: "invalid", code: "INVALID_PAGE_SELECTION",
  });
});

test("unexpected expansion failures propagate without retrying", () => {
  const failure = new Error("Expansion failed");
  const expand = vi.spyOn(pageSelection, "expandPageSelection").mockImplementationOnce(() => {
    throw failure;
  });
  try {
    expect(() => previewPrintSelection({ pageCount: 5 })).toThrow(failure);
    expect(expand).toHaveBeenCalledTimes(1);
  } finally {
    expand.mockRestore();
  }
});
