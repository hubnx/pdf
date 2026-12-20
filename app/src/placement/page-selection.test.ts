import { expect, test } from "vitest";
import { expandPageSelection, InvalidPageSelectionError } from "./page-selection.ts";

test("one, all, odd, even, and chosen ranges expand accurately and deduplicate", () => {
  expect(expandPageSelection({ target: { mode: "one", pageNumber: 4 }, totalPages: 8 })).toEqual([
    4,
  ]);
  expect(expandPageSelection({ target: { mode: "all" }, totalPages: 4 })).toEqual([1, 2, 3, 4]);
  expect(expandPageSelection({ target: { mode: "odd" }, totalPages: 5 })).toEqual([1, 3, 5]);
  expect(expandPageSelection({ target: { mode: "even" }, totalPages: 5 })).toEqual([2, 4]);
  expect(
    expandPageSelection({ target: { mode: "chosen", expression: "3, 1-2, 2, 5-6" }, totalPages: 8 }),
  ).toEqual([1, 2, 3, 5, 6]);
});

test.each(["0", "9", "5-2", "abc", "", "1, , 3", "1-9"])(
  "out-of-range, reversed, and empty chosen selection %j fails loudly",
  (expression) => {
    let caught: unknown;
    try {
      expandPageSelection({ target: { mode: "chosen", expression }, totalPages: 8 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InvalidPageSelectionError);
    expect((caught as InvalidPageSelectionError).code).toBe("INVALID_PAGE_SELECTION");
  },
);

test("even pages on a 1-page document and invalid page counts fail loudly", () => {
  expect(() => expandPageSelection({ target: { mode: "even" }, totalPages: 1 })).toThrow(
    InvalidPageSelectionError,
  );
  expect(() =>
    expandPageSelection({ target: { mode: "one", pageNumber: 0 }, totalPages: 3 }),
  ).toThrow(InvalidPageSelectionError);
  expect(() => expandPageSelection({ target: { mode: "all" }, totalPages: 0 })).toThrow(
    InvalidPageSelectionError,
  );
});
