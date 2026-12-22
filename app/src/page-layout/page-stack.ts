import type { PdfPageViewport } from "../document/pdf-loader.ts";

interface Viewport {
  scrollTop: number;
  viewportHeight: number;
}

interface PageAnchor {
  pageNumber: number;
  fraction: number;
}

export function layoutPages({ pages, gapPixels }: {
  pages: readonly Pick<PdfPageViewport, "height">[];
  gapPixels: number;
}) {
  if (!pages.length) throw new RangeError("A page stack needs at least one page.");
  if (!Number.isFinite(gapPixels) || gapPixels < 0) throw new RangeError("Page gap must be non-negative.");

  let totalHeight = 0;
  const positions = pages.map(({ height }, index) => {
    if (!Number.isFinite(height) || height <= 0) throw new RangeError("Page height must be positive.");
    const top = index === 0 ? 0 : totalHeight + gapPixels;
    const bottom = top + height;
    totalHeight = bottom;
    return { pageNumber: index + 1, top, bottom, height };
  });

  function pageAt(pageNumber: number) {
    const page = positions[pageNumber - 1];
    if (!page) throw new RangeError("Page number is outside this stack.");
    return page;
  }

  function clampScroll(scrollTop: number, viewportHeight: number) {
    return Math.max(0, Math.min(scrollTop, totalHeight - viewportHeight));
  }

  function firstPageIndex(top: number) {
    // Bottoms are exclusive, so a top in a gap belongs to the following page.
    let low = 0;
    let high = positions.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (positions[middle]!.bottom <= top) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function visible({ scrollTop, viewportHeight }: Viewport) {
    const top = clampScroll(scrollTop, viewportHeight);
    const bottom = top + viewportHeight;
    const firstIndex = firstPageIndex(top);
    const first = positions[firstIndex]!;
    if (viewportHeight <= 0 || first.top >= bottom) return null;

    let lastVisiblePage = first.pageNumber;
    let currentPage = first.pageNumber;
    let mostVisibleHeight = 0;
    for (let index = firstIndex; index < positions.length; index++) {
      const page = positions[index]!;
      if (page.top >= bottom) break;
      lastVisiblePage = page.pageNumber;
      // Subtracting accumulated offsets can break ties between equal fractional heights.
      const visibleHeight = top <= page.top && page.bottom <= bottom
        ? page.height
        : Math.min(page.bottom, bottom) - Math.max(page.top, top);
      if (visibleHeight > mostVisibleHeight) {
        currentPage = page.pageNumber;
        mostVisibleHeight = visibleHeight;
      }
    }
    return { firstVisiblePage: first.pageNumber, lastVisiblePage, currentPage };
  }

  function anchor({ scrollTop, viewportHeight }: Viewport): PageAnchor {
    const top = clampScroll(scrollTop, viewportHeight);
    const page = positions[firstPageIndex(top)]!;
    return { pageNumber: page.pageNumber, fraction: Math.max(0, top - page.top) / page.height };
  }

  function restore({ anchor, viewportHeight }: { anchor: PageAnchor; viewportHeight: number }) {
    const page = pageAt(anchor.pageNumber);
    return clampScroll(page.top + anchor.fraction * page.height, viewportHeight);
  }

  return { totalHeight, topOf: (pageNumber: number) => pageAt(pageNumber).top, visible, anchor, restore };
}
