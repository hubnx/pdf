import { expect, test, vi } from "vitest";
import { createSearchNavigator, extractDocumentPagesText, searchPagesText } from "./search.ts";

test("extraction reads each page once and keeps spaces, split words and line breaks", async () => {
  const item = (text: string, x: number) =>
    ({ text, hasEOL: false, transform: [10, 0, 0, 10, x, 60], width: 20, height: 10 });
  const first = vi.fn(async () => [
    item("In", 0), item("voice", 20.1), item("total", 46), { ...item("", 66), hasEOL: true },
    item("one ", 0), { ...item("euro", 30), hasEOL: true },
  ]);
  const second = vi.fn(async () => [item("مر", 50), item("حبا", 30), item("بكم", 5)]);
  const document = {
    pageCount: 2,
    getPage: async (pageNumber: number) => ({
      pageNumber, getTextItems: pageNumber === 1 ? first : second,
      render: vi.fn(), getViewport: vi.fn(), getAnnotations: vi.fn(),
    }),
    destroy: vi.fn(), saveBytes: vi.fn(), getOutline: vi.fn(), resolveDestinationPageNumber: vi.fn(),
  };
  expect(await extractDocumentPagesText({ document })).toEqual([
    { pageNumber: 1, text: "Invoice total\none euro\n" }, { pageNumber: 2, text: "مرحبا بكم" },
  ]);
  expect(first).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledOnce();
});

const pages = [{ pageNumber: 1, text: "  Cat cats " }, { pageNumber: 2, text: "🐾 cat!" }];

test("case-insensitive, case-sensitive, and whole-word search return exact offsets", () => {
  const query = "cat";
  const matches = searchPagesText({ pages, search: { query } });
  expect(matches).toEqual([
    { matchIndex: 0, pageNumber: 1, startOffset: 2, endOffset: 5, matchedText: "Cat", snippet: "Cat cats" },
    { matchIndex: 1, pageNumber: 1, startOffset: 6, endOffset: 9, matchedText: "cat", snippet: "Cat cats" },
    { matchIndex: 2, pageNumber: 2, startOffset: 3, endOffset: 6, matchedText: "cat", snippet: "🐾 cat!" },
  ]);
  expect(searchPagesText({ pages, search: { query, caseSensitive: true } })).toEqual([
    { ...matches[1], matchIndex: 0 }, { ...matches[2], matchIndex: 1 },
  ]);
  expect(searchPagesText({ pages, search: { query, wholeWord: true } })).toEqual([
    matches[0], { ...matches[2], matchIndex: 1 },
  ]);
});

test("whole words exclude adjacent Unicode letters and combining marks", () => {
  const pages = [{ pageNumber: 1, text: "котик скот кот́ Кот" }];
  expect(searchPagesText({ pages, search: { query: "кот", wholeWord: true } }))
    .toMatchObject([{ matchedText: "Кот", startOffset: 16, endOffset: 19 }]);
});

test("regex special characters in queries are treated literally", () => {
  for (const query of ["$100 (net) [USD]", "(", "[", "*", "\\", "?"]) {
    const pages = [{ pageNumber: 1, text: `pay ${query} now` }];
    expect(searchPagesText({ pages, search: { query } })).toMatchObject([{ matchedText: query, startOffset: 4 }]);
  }
});

test("empty or whitespace query returns zero matches", () => {
  for (const query of ["", " \t\n"]) expect(searchPagesText({ pages, search: { query } })).toEqual([]);
});

test("search navigator wraps forward and backward across all matches", () => {
  const matches = searchPagesText({ pages, search: { query: "cat" } });
  const navigator = createSearchNavigator(matches);
  expect(navigator.current()).toBe(matches[0]);
  expect(navigator.previous()).toBe(matches[2]);
  expect(navigator.next()).toBe(matches[0]);
  expect(navigator.jumpTo(4)).toBe(matches[1]);
  expect(navigator.current()).toBe(matches[1]);
  expect(navigator.jumpTo(-1)).toBe(matches[2]);

  const empty = createSearchNavigator([]);
  expect([empty.current(), empty.next(), empty.previous(), empty.jumpTo(0)]).toEqual([null, null, null, null]);
});
