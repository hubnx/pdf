export interface ThumbnailState {
  pageNumber: number;
  status: "idle" | "rendering" | "ready" | "error";
  selected: boolean;
}

export function createThumbnailController(options: {
  pageCount: number;
  overscan?: number;
  renderThumbnail: (options: { pageNumber: number; signal: AbortSignal }) => Promise<void>;
}) {
  const { pageCount, overscan = 2, renderThumbnail } = options;
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new RangeError("Page count must be a positive integer.");
  }
  if (!Number.isInteger(overscan) || overscan < 0) {
    throw new RangeError("Overscan must be a non-negative integer.");
  }

  // Track only touched pages so opening a large PDF never walks every page up front.
  const statuses = new Map<number, ThumbnailState["status"]>();
  const inFlight = new Map<number, AbortController>();
  let selectedPage = 1;
  let destroyed = false;

  function abortPage(pageNumber: number, controller: AbortController) {
    inFlight.delete(pageNumber);
    statuses.set(pageNumber, "idle");
    controller.abort();
  }

  function startRender(pageNumber: number) {
    const controller = new AbortController();
    inFlight.set(pageNumber, controller);
    statuses.set(pageNumber, "rendering");

    const finish = (status: "ready" | "error") => {
      if (inFlight.get(pageNumber) !== controller) return;
      inFlight.delete(pageNumber);
      if (!controller.signal.aborted && !destroyed) statuses.set(pageNumber, status);
    };

    let renderPromise: Promise<void>;
    try {
      renderPromise = renderThumbnail({ pageNumber, signal: controller.signal });
    } catch {
      finish("error");
      return;
    }
    renderPromise.then(() => finish("ready"), () => finish("error"));
  }

  return {
    setVisibleRange(range: { firstVisiblePage: number; lastVisiblePage: number }): void {
      if (destroyed) return;
      const start = Math.max(1, Math.floor(range.firstVisiblePage) - overscan);
      const end = Math.min(pageCount, Math.floor(range.lastVisiblePage) + overscan);

      for (const [pageNumber, controller] of inFlight) {
        if (pageNumber < start || pageNumber > end) abortPage(pageNumber, controller);
      }
      for (let pageNumber = start; pageNumber <= end; pageNumber++) {
        if ((statuses.get(pageNumber) ?? "idle") === "idle") startRender(pageNumber);
      }
    },

    selectPage(pageNumber: number): void {
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
        throw new RangeError(`Page number ${pageNumber} is outside 1..${pageCount}.`);
      }
      selectedPage = pageNumber;
    },

    getSelectedPage: () => selectedPage,

    getStates: (): readonly ThumbnailState[] =>
      Array.from({ length: pageCount }, (_, index) => {
        const pageNumber = index + 1;
        return {
          pageNumber,
          status: statuses.get(pageNumber) ?? "idle",
          selected: pageNumber === selectedPage,
        };
      }),

    destroy(): void {
      destroyed = true;
      for (const [pageNumber, controller] of inFlight) abortPage(pageNumber, controller);
    },
  };
}
