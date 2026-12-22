import { expect, test } from "vitest";
import { layoutPages } from "./page-stack.ts";

const pages = [{ height: 100 }, { height: 200 }, { height: 50 }] as const;
const stack = layoutPages({ pages, gapPixels: 10 });

test("mixed page heights have one-based tops and no trailing gap", () => {
  expect(stack.topOf(1)).toBe(0);
  expect(stack.topOf(2)).toBe(110);
  expect(stack.topOf(3)).toBe(320);
  expect(stack.totalHeight).toBe(370);
});

test("fractional CSS pixels survive layout, visibility and restoration", () => {
  const layout = layoutPages({ pages: [{ height: 20.25 }, { height: 41.5 }], gapPixels: 0.5 });
  expect(layout.topOf(2)).toBe(20.75);
  expect(layout.totalHeight).toBe(62.25);
  expect(layout.visible({ scrollTop: 20, viewportHeight: 1.25 })).toEqual({
    firstVisiblePage: 1, lastVisiblePage: 2, currentPage: 2,
  });
  const anchor = layout.anchor({ scrollTop: 41.5, viewportHeight: 10 });
  expect(anchor).toEqual({ pageNumber: 2, fraction: 0.5 });
  expect(layout.restore({ anchor, viewportHeight: 10 })).toBe(41.5);
});

test("the stack needs pages with positive heights and a non-negative gap", () => {
  expect(() => layoutPages({ pages: [], gapPixels: 0 })).toThrow(RangeError);
  expect(() => layoutPages({ pages: [{ height: 0 }], gapPixels: 0 })).toThrow(RangeError);
  expect(() => layoutPages({ pages, gapPixels: -1 })).toThrow(RangeError);
});

test("looking up or restoring a page outside the stack fails", () => {
  for (const pageNumber of [0, 1.5, 4]) {
    expect(() => stack.topOf(pageNumber)).toThrow(RangeError);
    const anchor = { pageNumber, fraction: 0 };
    expect(() => stack.restore({ anchor, viewportHeight: 50 })).toThrow(RangeError);
  }
});

test("the earlier page wins a tie until more of the next page is visible", () => {
  expect(stack.visible({ scrollTop: 80, viewportHeight: 50 })).toEqual({
    firstVisiblePage: 1, lastVisiblePage: 2, currentPage: 1,
  });
  expect(stack.visible({ scrollTop: 81, viewportHeight: 50 })).toEqual({
    firstVisiblePage: 1, lastVisiblePage: 2, currentPage: 2,
  });
});

test("equal fractional heights still tie when several whole pages fit", () => {
  const pages = Array.from({ length: 3 }, () => ({ height: 100.2 }));
  const layout = layoutPages({ pages, gapPixels: 0 });
  expect(layout.visible({ scrollTop: 0, viewportHeight: 400 })).toEqual({
    firstVisiblePage: 1, lastVisiblePage: 3, currentPage: 1,
  });
});

test("touching the page on either side of a gap contributes no height", () => {
  expect(stack.visible({ scrollTop: 100, viewportHeight: 10 })).toBeNull();
  expect(stack.visible({ scrollTop: 99, viewportHeight: 11 })).toEqual({
    firstVisiblePage: 1, lastVisiblePage: 1, currentPage: 1,
  });
  expect(stack.visible({ scrollTop: 100, viewportHeight: 11 })).toEqual({
    firstVisiblePage: 2, lastVisiblePage: 2, currentPage: 2,
  });
});

test("without gaps a shared edge belongs to the page starting there", () => {
  const layout = layoutPages({ pages, gapPixels: 0 });
  expect(layout.visible({ scrollTop: 100, viewportHeight: 200 })).toEqual({
    firstVisiblePage: 2, lastVisiblePage: 2, currentPage: 2,
  });
  expect(layout.anchor({ scrollTop: 100, viewportHeight: 200 })).toEqual({ pageNumber: 2, fraction: 0 });
});

test("overscroll clamps both the visible range and the anchor at each end", () => {
  const before = { scrollTop: -500, viewportHeight: 25 };
  const after = { scrollTop: 500, viewportHeight: 25 };
  expect(stack.visible(before)).toEqual({ firstVisiblePage: 1, lastVisiblePage: 1, currentPage: 1 });
  expect(stack.anchor(before)).toEqual({ pageNumber: 1, fraction: 0 });
  expect(stack.visible(after)).toEqual({ firstVisiblePage: 3, lastVisiblePage: 3, currentPage: 3 });
  expect(stack.anchor(after)).toEqual({ pageNumber: 3, fraction: 0.5 });
});

test("a viewport taller than the stack shows every page and selects the tallest", () => {
  const viewport = { scrollTop: 200, viewportHeight: 500 };
  expect(stack.visible(viewport)).toEqual({ firstVisiblePage: 1, lastVisiblePage: 3, currentPage: 2 });
  expect(stack.anchor(viewport)).toEqual({ pageNumber: 1, fraction: 0 });
});

test("doubling page heights keeps the same fraction down the page with a fixed gap", () => {
  const anchor = stack.anchor({ scrollTop: 160, viewportHeight: 50 });
  expect(anchor).toEqual({ pageNumber: 2, fraction: 0.25 });
  const doubled = layoutPages({ pages: pages.map(({ height }) => ({ height: height * 2 })), gapPixels: 10 });
  expect(doubled.restore({ anchor, viewportHeight: 50 })).toBe(310);
});

test("a gap anchors to the next page even when the viewport shows no page", () => {
  const anchor = stack.anchor({ scrollTop: 105, viewportHeight: 5 });
  expect(anchor).toEqual({ pageNumber: 2, fraction: 0 });
  expect(stack.restore({ anchor, viewportHeight: 5 })).toBe(110);
});

test("restoring near the end stops at the new viewport's scroll limit", () => {
  const anchor = stack.anchor({ scrollTop: 360, viewportHeight: 10 });
  expect(stack.restore({ anchor, viewportHeight: 100 })).toBe(270);
  expect(stack.restore({ anchor, viewportHeight: 500 })).toBe(0);
});

test("replacing estimates cannot change an existing layout", () => {
  const estimate = { height: 100 };
  const estimates = [estimate, estimate];
  const layout = layoutPages({ pages: estimates, gapPixels: 10 });
  estimate.height = 500;
  estimates.length = 0;
  expect(layout.totalHeight).toBe(210);
  expect(layout.topOf(2)).toBe(110);
  const viewport = { scrollTop: 160, viewportHeight: 50 };
  expect(layout.visible(viewport)).toEqual({ firstVisiblePage: 2, lastVisiblePage: 2, currentPage: 2 });
  expect(layout.anchor(viewport)).toEqual({ pageNumber: 2, fraction: 0.5 });
});

test("a query near the end of a long stack finds the final two pages", () => {
  const pages = Array.from({ length: 100_000 }, () => ({ height: 90 }));
  const layout = layoutPages({ pages, gapPixels: 10 });
  const viewport = { scrollTop: 9_999_845, viewportHeight: 110 };
  expect(layout.visible(viewport)).toEqual({
    firstVisiblePage: 99_999, lastVisiblePage: 100_000, currentPage: 100_000,
  });
  expect(layout.anchor(viewport)).toEqual({ pageNumber: 99_999, fraction: 0.5 });
});
