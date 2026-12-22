// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import type { PdfTextItem } from "../document/pdf-loader.ts";
import { toCssCustomProperties } from "../theme/tokens.ts";
import { createSearchNavigator, searchPagesText } from "../viewer/search.ts";
import {
  type ClipboardWriter, copySelectedText, renderAccessibleTextLayer, textRuns,
} from "../viewer/text-selection.ts";
import { showActiveHit } from "./active-hit.ts";

interface CapturedRange {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
  text: string;
}

function makeTextItem(
  text: string,
  x: number,
  y: number,
  { width = 20, height = 12, hasEOL = false } = {},
): PdfTextItem {
  return { text, hasEOL, transform: [height, 0, 0, height, x, y], width, height };
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON() { return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }; },
  };
}

function makeRectList(rects: readonly DOMRect[]): DOMRectList {
  const list = [...rects] as unknown as DOMRectList;
  Object.defineProperty(list, "item", {
    value: (index: number) => rects[index] ?? null,
    enumerable: false,
  });
  return list;
}

function buildPageText(textItems: readonly PdfTextItem[]): string {
  let text = "";
  for (const run of textRuns(textItems)) text += run.text;
  return text;
}

// A page 100 units tall shown at scale 1: PDF y runs up from the bottom, so the transform flips it.
const unitViewport = { width: 400, height: 100, scale: 1, rotation: 0, transform: [1, 0, 0, -1, 0, 100] };

function createPageFixture({ pageNumber, textItems, overlayRect }: {
  pageNumber: number;
  textItems: readonly PdfTextItem[];
  overlayRect?: DOMRect;
}) {
  const page = document.createElement("div");
  const textLayer = document.createElement("div");
  const overlay = document.createElement("div");
  overlay.style.position = "absolute";
  page.append(textLayer, overlay);
  document.body.append(page);

  renderAccessibleTextLayer({ container: textLayer, pageNumber, textItems, viewport: unitViewport });
  vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(overlayRect ?? makeRect(0, 0, 400, 600));

  return { page, textLayer, overlay };
}

function stubRangeRects(rects: readonly DOMRect[]) {
  const captured: CapturedRange[] = [];
  vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
    captured.push({
      startContainer: this.startContainer,
      startOffset: this.startOffset,
      endContainer: this.endContainer,
      endOffset: this.endOffset,
      text: this.toString(),
    });
    return makeRectList(rects);
  });
  return captured;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

test("maps a hit after an emoji split across two spans using UTF-16 offsets", () => {
  const textItems = [
    makeTextItem("🐾 ca", 10, 80, { width: 30 }),
    makeTextItem("t!", 40, 80, { width: 12 }),
  ];
  const pages = [{ pageNumber: 1, text: buildPageText(textItems) }];
  const [match] = searchPagesText({ pages, search: { query: "cat" } });
  expect(match).toMatchObject({ pageNumber: 1, startOffset: 3, endOffset: 6, matchedText: "cat" });

  const { textLayer, overlay } = createPageFixture({ pageNumber: 1, textItems });
  const captured = stubRangeRects([makeRect(28, 12, 24, 14)]);

  const count = showActiveHit({ textLayer, overlay, pageNumber: 1, match: match! });

  expect(count).toBe(1);
  const spans = textLayer.querySelectorAll("span");
  expect(captured).toEqual([{
    startContainer: spans[0]!.firstChild,
    startOffset: 3,
    endContainer: spans[1]!.firstChild,
    endOffset: 1,
    text: "cat",
  }]);
  expect(overlay.children).toHaveLength(1);
  const box = overlay.firstElementChild as HTMLElement;
  expect(box.style.left).toBe("28px");
  expect(box.style.top).toBe("12px");
  expect(box.style.width).toBe("24px");
  expect(box.style.height).toBe("14px");
  expect(box.style.outlineColor).toBe("var(--hubnx-focus-ring)");
  expect(box.style.outlineStyle).toBe("solid");
  expect(box.style.backgroundColor).toContain("var(--hubnx-focus-ring)");
  expect(toCssCustomProperties("light")).toHaveProperty("--hubnx-focus-ring");
  expect(toCssCustomProperties("dark")).toHaveProperty("--hubnx-focus-ring");
});

test("highlights only the chosen occurrence of a repeated word and includes textRuns separators", () => {
  const textItems = [
    makeTextItem("cat", 10, 80, { width: 20 }),
    makeTextItem("sat", 40, 80, { width: 20 }),
    makeTextItem("cat", 70, 80, { width: 20, hasEOL: true }),
    makeTextItem("cat", 10, 60, { width: 20 }),
  ];
  const pageText = buildPageText(textItems);
  expect(pageText).toBe("cat sat cat\ncat");

  const pages = [{ pageNumber: 2, text: pageText }];
  const { textLayer, overlay } = createPageFixture({ pageNumber: 2, textItems });
  const spans = textLayer.querySelectorAll("span");
  const captured = stubRangeRects([makeRect(70, 12, 20, 14)]);

  const navigator = createSearchNavigator(searchPagesText({ pages, search: { query: "cat" } }));
  const secondOccurrence = navigator.next();
  expect(secondOccurrence).toMatchObject({ matchIndex: 1, startOffset: 8, endOffset: 11, matchedText: "cat" });

  expect(showActiveHit({ textLayer, overlay, pageNumber: 2, match: secondOccurrence })).toBe(1);
  expect(captured.at(-1)).toEqual({
    startContainer: spans[2]!.firstChild,
    startOffset: 0,
    endContainer: spans[2]!.firstChild,
    endOffset: 3,
    text: "cat",
  });

  // Match across the space separator inserted by textRuns between spans 0 and 1.
  const [spaceSeparated] = searchPagesText({ pages, search: { query: "cat sat" } });
  expect(showActiveHit({ textLayer, overlay, pageNumber: 2, match: spaceSeparated! })).toBe(1);
  expect(captured.at(-1)).toEqual({
    startContainer: spans[0]!.firstChild,
    startOffset: 0,
    endContainer: spans[1]!.firstChild,
    endOffset: 3,
    text: "cat sat",
  });

  // Match across the newline separator inserted by textRuns for hasEOL.
  const [newlineSeparated] = searchPagesText({ pages, search: { query: "cat\ncat" } });
  expect(showActiveHit({ textLayer, overlay, pageNumber: 2, match: newlineSeparated! })).toBe(1);
  expect(captured.at(-1)).toEqual({
    startContainer: spans[2]!.firstChild,
    startOffset: 0,
    endContainer: spans[3]!.firstChild,
    endOffset: 3,
    text: "cat\ncat",
  });
});

test("paints local boxes relative to an offset overlay, ignores zero-area rects, and replaces old boxes", () => {
  const textItems = [
    makeTextItem("First", 10, 80, { width: 30, hasEOL: true }),
    makeTextItem("line", 10, 60, { width: 24 }),
  ];
  const pages = [{ pageNumber: 1, text: buildPageText(textItems) }];
  const [multilineMatch] = searchPagesText({ pages, search: { query: "First\nline" } });
  const [secondMatch] = searchPagesText({ pages, search: { query: "line" } });

  const { page, textLayer, overlay } = createPageFixture({
    pageNumber: 1,
    textItems,
    overlayRect: makeRect(120, 80, 400, 600),
  });
  const siblingLayer = document.createElement("div");
  siblingLayer.textContent = "keep";
  page.append(siblingLayer);

  const rectsSpy = vi.spyOn(Range.prototype, "getClientRects").mockReturnValueOnce(makeRectList([
    makeRect(145, 100, 60, 14),
    makeRect(205, 100, 0, 14),
    makeRect(130, 118, 42, 0),
    makeRect(130, 118, 42, 16),
  ]));

  const firstCount = showActiveHit({ textLayer, overlay, pageNumber: 1, match: multilineMatch! });
  expect(firstCount).toBe(2);
  expect(overlay.children).toHaveLength(2);
  const firstBoxes = Array.from(overlay.children) as HTMLElement[];
  expect(firstBoxes.map((box) => ({
    position: box.style.position,
    left: box.style.left,
    top: box.style.top,
    width: box.style.width,
    height: box.style.height,
  }))).toEqual([
    { position: "absolute", left: "25px", top: "20px", width: "60px", height: "14px" },
    { position: "absolute", left: "10px", top: "38px", width: "42px", height: "16px" },
  ]);

  rectsSpy.mockReturnValueOnce(makeRectList([makeRect(130, 118, 42, 16)]));
  const secondCount = showActiveHit({ textLayer, overlay, pageNumber: 1, match: secondMatch! });
  expect(secondCount).toBe(1);
  expect(overlay.children).toHaveLength(1);
  const replacementBox = overlay.firstElementChild as HTMLElement;
  expect(replacementBox).not.toBe(firstBoxes[0]);
  expect(replacementBox).not.toBe(firstBoxes[1]);
  expect(replacementBox.style.left).toBe("10px");
  expect(replacementBox.style.top).toBe("38px");
  expect(siblingLayer.textContent).toBe("keep");
});

test("clears the overlay on null, different page, stale text, and absent end without searching elsewhere", () => {
  const textItems = [
    makeTextItem("alpha", 10, 80, { width: 30 }),
    makeTextItem("beta", 50, 80, { width: 24 }),
  ];
  const pages = [{ pageNumber: 1, text: buildPageText(textItems) }];
  const [match] = searchPagesText({ pages, search: { query: "alpha" } });
  const { textLayer, overlay } = createPageFixture({ pageNumber: 1, textItems });
  stubRangeRects([makeRect(10, 10, 30, 14)]);

  const paintValid = () => {
    expect(showActiveHit({ textLayer, overlay, pageNumber: 1, match: match! })).toBe(1);
    expect(overlay.children).toHaveLength(1);
  };

  // Null match clears an active hit.
  paintValid();
  expect(showActiveHit({ textLayer, overlay, pageNumber: 1, match: null })).toBe(0);
  expect(overlay.children).toHaveLength(0);

  // A match belonging to another page clears this page's overlay.
  paintValid();
  expect(showActiveHit({ textLayer, overlay, pageNumber: 2, match: match! })).toBe(0);
  expect(overlay.children).toHaveLength(0);

  // Stale text at the offsets clears the hit even when the word still exists elsewhere in the layer.
  paintValid();
  renderAccessibleTextLayer({
    container: textLayer,
    pageNumber: 1,
    textItems: [
      makeTextItem("gamma", 10, 80, { width: 30 }),
      makeTextItem("alpha", 50, 80, { width: 30 }),
    ],
    viewport: unitViewport,
  });
  expect(showActiveHit({ textLayer, overlay, pageNumber: 1, match: match! })).toBe(0);
  expect(overlay.children).toHaveLength(0);

  // Restore original layer, repaint, then truncate so endOffset has no endpoint.
  renderAccessibleTextLayer({ container: textLayer, pageNumber: 1, textItems, viewport: unitViewport });
  paintValid();
  renderAccessibleTextLayer({
    container: textLayer,
    pageNumber: 1,
    textItems: [makeTextItem("alp", 10, 80, { width: 18 })],
    viewport: unitViewport,
  });
  expect(showActiveHit({ textLayer, overlay, pageNumber: 1, match: match! })).toBe(0);
  expect(overlay.children).toHaveLength(0);
});

test("preserves existing selection, focus and text spans while keeping the overlay non-interactive and text-free", async () => {
  const textItems = [
    makeTextItem("Keep", 10, 80, { width: 28 }),
    makeTextItem("selected", 44, 80, { width: 48 }),
    makeTextItem("target", 98, 80, { width: 36 }),
  ];
  const pages = [{ pageNumber: 1, text: buildPageText(textItems) }];
  const [match] = searchPagesText({ pages, search: { query: "target" } });
  const { page, textLayer, overlay } = createPageFixture({ pageNumber: 1, textItems });
  stubRangeRects([makeRect(98, 12, 36, 14)]);

  const focusHolder = document.createElement("button");
  focusHolder.type = "button";
  focusHolder.textContent = "Next match";
  page.append(focusHolder);
  focusHolder.focus();
  expect(document.activeElement).toBe(focusHolder);

  const originalSpans = Array.from(textLayer.querySelectorAll("span"));
  const originalHtml = textLayer.innerHTML;
  const selection = document.getSelection()!;
  const selectedRange = document.createRange();
  selectedRange.setStart(originalSpans[0]!.firstChild!, 0);
  selectedRange.setEnd(originalSpans[1]!.firstChild!, 8);
  selection.removeAllRanges();
  selection.addRange(selectedRange);
  expect(selection.toString()).toBe("Keep selected");

  expect(showActiveHit({ textLayer, overlay, pageNumber: 1, match: match! })).toBe(1);

  const clipboard = { writeText: vi.fn<ClipboardWriter["writeText"]>().mockResolvedValue(undefined) };
  expect(await copySelectedText({ selection: document.getSelection(), clipboard })).toEqual({
    copied: true,
    characterCount: 13,
  });
  expect(clipboard.writeText).toHaveBeenCalledWith("Keep selected");

  expect(document.activeElement).toBe(focusHolder);
  expect(textLayer.innerHTML).toBe(originalHtml);
  expect(Array.from(textLayer.querySelectorAll("span"))).toEqual(originalSpans);

  expect(overlay.textContent).toBe("");
  expect(overlay.getAttribute("aria-hidden")).toBe("true");
  expect(overlay.inert).toBe(true);
  expect(overlay.getAttribute("tabindex")).toBeNull();
  expect(overlay.style.pointerEvents).toBe("none");
  expect(overlay.style.userSelect).toBe("none");

  const box = overlay.firstElementChild as HTMLElement;
  expect(box.textContent).toBe("");
  expect(box.getAttribute("tabindex")).toBeNull();
  expect(box.style.pointerEvents).toBe("none");
  expect(box.style.userSelect).toBe("none");

  overlay.focus();
  expect(document.activeElement).toBe(focusHolder);
  box.focus();
  expect(document.activeElement).toBe(focusHolder);
});
