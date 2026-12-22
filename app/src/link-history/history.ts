import type { LoadedPdfDocument } from "../document/pdf-loader.ts";

export function createLinkHistory({ pageCount }: Pick<LoadedPdfDocument, "pageCount">) {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new RangeError("Page count must be a positive integer.");
  }

  const backPages: number[] = [];
  const forwardPages: number[] = [];

  function checkPage(pageNumber: number) {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
      throw new RangeError("Page number is outside this PDF.");
    }
  }

  function move(from: number, destinations: number[], opposite: number[]): number | null {
    checkPage(from);
    // Scrolling can put the reader on a saved page without a history move.
    while (destinations.at(-1) === from) destinations.pop();
    const target = destinations.pop();
    if (target === undefined) return null;
    opposite.push(from);
    return target;
  }

  return {
    follow({ from, targetPageNumber }: { from: number; targetPageNumber: number }): number | null {
      checkPage(from);
      checkPage(targetPageNumber);
      if (from === targetPageNumber) return null;
      backPages.push(from);
      forwardPages.length = 0;
      return targetPageNumber;
    },
    back({ from }: { from: number }) {
      return move(from, backPages, forwardPages);
    },
    forward({ from }: { from: number }) {
      return move(from, forwardPages, backPages);
    },
    availability() {
      return { canGoBack: backPages.length > 0, canGoForward: forwardPages.length > 0 };
    },
  };
}
