type ThumbnailRenderState =
  | { status: "idle" | "rendering" | "ready" }
  | { status: "error"; cause: unknown };

export type ThumbnailState = ThumbnailRenderState & {
  pageNumber: number;
  selected: boolean;
};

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
  const states = new Map<number, ThumbnailRenderState>();
  const inFlight = new Map<number, AbortController>();
  let selectedPage = 1;
  let destroyed = false;

  function abortPage(pageNumber: number, controller: AbortController) {
    inFlight.delete(pageNumber);
    states.delete(pageNumber);
    controller.abort();
  }

  async function startRender(pageNumber: number) {
    const controller = new AbortController();
    inFlight.set(pageNumber, controller);
    states.set(pageNumber, { status: "rendering" });

    let result: ThumbnailRenderState;
    try {
      await renderThumbnail({ pageNumber, signal: controller.signal });
      result = { status: "ready" };
    } catch (cause) {
      result = { status: "error", cause };
    }
    if (inFlight.get(pageNumber) !== controller) return;
    inFlight.delete(pageNumber);
    states.set(pageNumber, result);
    if (result.status === "error") console.error("pdf.thumbnail_render_failed", { pageNumber, cause: result.cause });
  }

  return {
    setVisibleRange(range: { firstVisiblePage: number; lastVisiblePage: number }): void {
      if (destroyed) return;
      const firstVisible = Math.floor(range.firstVisiblePage);
      const lastVisible = Math.floor(range.lastVisiblePage);
      const start = Math.max(1, firstVisible - overscan);
      const end = Math.min(pageCount, lastVisible + overscan);

      for (const [pageNumber, controller] of inFlight) {
        if (pageNumber < start || pageNumber > end) abortPage(pageNumber, controller);
      }
      for (let pageNumber = start; pageNumber <= end; pageNumber++) {
        const status = states.get(pageNumber)?.status ?? "idle";
        const visible = pageNumber >= firstVisible && pageNumber <= lastVisible;
        if (status === "idle" || (status === "error" && visible)) void startRender(pageNumber);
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
          ...(states.get(pageNumber) ?? { status: "idle" }),
          selected: pageNumber === selectedPage,
        };
      }),

    destroy(): void {
      destroyed = true;
      for (const [pageNumber, controller] of inFlight) abortPage(pageNumber, controller);
    },
  };
}
