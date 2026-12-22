import { expect, test } from "vitest";
import type { PdfPageLink } from "../viewer/links.ts";
import type { ResolvedOutlineItem } from "../viewer/outline.ts";
import { createLinkHistory } from "./history.ts";

test("resolved internal links and outline selections share one-based jumps", () => {
  const history = createLinkHistory({ pageCount: 8 });
  const link: PdfPageLink = { kind: "internal", rect: [1, 2, 3, 4], targetPageNumber: 8 };
  const chapter = {
    id: "outline-0", title: "Chapter 1", pageNumber: 3, externalUrl: null, children: [],
  } satisfies ResolvedOutlineItem;
  let currentPage = 1;
  function onSelectPage(targetPageNumber: number) {
    const page = history.follow({ from: currentPage, targetPageNumber });
    if (page !== null) currentPage = page;
  }

  onSelectPage(link.targetPageNumber);
  expect(currentPage).toBe(8);
  onSelectPage(chapter.pageNumber);
  expect(currentPage).toBe(3);
  expect(history.back({ from: currentPage })).toBe(8);
  expect(history.back({ from: 8 })).toBe(1);
});

test("Back after scrolling saves the page actually left for Forward", () => {
  const history = createLinkHistory({ pageCount: 10 });
  expect(history.follow({ from: 2, targetPageNumber: 7 })).toBe(7);
  expect(history.back({ from: 9 })).toBe(2);
  expect(history.forward({ from: 3 })).toBe(9);
  expect(history.back({ from: 9 })).toBe(3);
});

test("Back and Forward visit the most recent page first and stop at empty history", () => {
  const history = createLinkHistory({ pageCount: 6 });
  expect(history.availability()).toEqual({ canGoBack: false, canGoForward: false });
  history.follow({ from: 1, targetPageNumber: 5 });
  history.follow({ from: 5, targetPageNumber: 2 });
  expect(history.back({ from: 2 })).toBe(5);
  expect(history.back({ from: 5 })).toBe(1);
  expect(history.back({ from: 1 })).toBeNull();
  expect(history.availability()).toEqual({ canGoBack: false, canGoForward: true });
  expect(history.forward({ from: 1 })).toBe(5);
  expect(history.forward({ from: 5 })).toBe(2);
  expect(history.forward({ from: 2 })).toBeNull();
  expect(history.availability()).toEqual({ canGoBack: true, canGoForward: false });
});

function historyAtMiddlePage() {
  const history = createLinkHistory({ pageCount: 6 });
  history.follow({ from: 1, targetPageNumber: 3 });
  history.follow({ from: 3, targetPageNumber: 6 });
  history.back({ from: 6 });
  return history;
}

test("a new jump after Back discards Forward and remembers its own origin", () => {
  const history = historyAtMiddlePage();
  expect(history.follow({ from: 4, targetPageNumber: 2 })).toBe(2);
  expect(history.forward({ from: 2 })).toBeNull();
  expect(history.back({ from: 2 })).toBe(4);
  expect(history.back({ from: 4 })).toBe(1);
});

test("a same-page follow preserves both directions", () => {
  const history = historyAtMiddlePage();
  expect(history.follow({ from: 3, targetPageNumber: 3 })).toBeNull();
  expect(history.availability()).toEqual({ canGoBack: true, canGoForward: true });
  // Scroll away so skipping the current page cannot hide an extra entry for page 3.
  expect(history.back({ from: 4 })).toBe(1);
  expect(history.forward({ from: 1 })).toBe(4);
  expect(history.forward({ from: 4 })).toBe(6);
});

test("Back skips every consecutive origin already reached by scrolling", () => {
  const history = createLinkHistory({ pageCount: 6 });
  history.follow({ from: 1, targetPageNumber: 3 });
  history.follow({ from: 3, targetPageNumber: 5 });
  history.follow({ from: 3, targetPageNumber: 6 });
  expect(history.back({ from: 3 })).toBe(1);
  expect(history.forward({ from: 1 })).toBe(3);
  expect(history.forward({ from: 3 })).toBeNull();
});

test("Forward skips a page already reached by scrolling", () => {
  const history = historyAtMiddlePage();
  expect(history.back({ from: 3 })).toBe(1);
  expect(history.forward({ from: 3 })).toBe(6);
  expect(history.back({ from: 6 })).toBe(3);
});

test("redundant entries alone return null without adding an opposite move", () => {
  const history = historyAtMiddlePage();
  expect(history.back({ from: 1 })).toBeNull();
  expect(history.forward({ from: 6 })).toBeNull();
  expect(history.availability()).toEqual({ canGoBack: false, canGoForward: false });
});

test.each([0, 7, 1.5, NaN])("invalid page %s leaves both directions intact", (page) => {
  const history = historyAtMiddlePage();
  expect(() => history.follow({ from: page, targetPageNumber: 4 })).toThrow(RangeError);
  expect(() => history.follow({ from: 3, targetPageNumber: page })).toThrow(RangeError);
  expect(() => history.follow({ from: page, targetPageNumber: page })).toThrow(RangeError);
  expect(() => history.back({ from: page })).toThrow(RangeError);
  expect(() => history.forward({ from: page })).toThrow(RangeError);
  expect(history.back({ from: 4 })).toBe(1);
  expect(history.forward({ from: 1 })).toBe(4);
  expect(history.forward({ from: 4 })).toBe(6);
});

test.each([0, 1.5])("history requires a positive integer page count, rejecting %s", (pageCount) => {
  expect(() => createLinkHistory({ pageCount })).toThrow(RangeError);
});

test("documents with the same page count never share either direction", () => {
  const first = historyAtMiddlePage();
  const second = createLinkHistory({ pageCount: 6 });
  expect(second.back({ from: 2 })).toBeNull();
  expect(second.forward({ from: 2 })).toBeNull();
  second.follow({ from: 2, targetPageNumber: 5 });
  expect(first.forward({ from: 3 })).toBe(6);
  expect(first.back({ from: 6 })).toBe(3);
  expect(first.back({ from: 3 })).toBe(1);
  expect(second.back({ from: 5 })).toBe(2);
});
