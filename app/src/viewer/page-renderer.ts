import type { LoadedPdfDocument, PdfRenderHandle } from "../document/pdf-loader.ts";
import type { PageRotation } from "./zoom.ts";

export interface CanvasRenderSurface {
  width: number;
  height: number;
  style: { width: string; height: string };
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
}

export class CanvasContextUnavailableError extends Error {
  constructor() {
    super("This page can't be drawn because the 2D canvas is unavailable.");
    this.name = "CanvasContextUnavailableError";
  }
}

interface RenderRequest {
  handle?: PdfRenderHandle;
}

export function createPageRenderer({ document }: { document: LoadedPdfDocument }) {
  const active = new Map<CanvasRenderSurface, RenderRequest>();

  async function renderPage({ pageNumber, canvas, devicePixelRatio = 1, ...viewport }: {
    pageNumber: number;
    canvas: CanvasRenderSurface;
    scale: number;
    rotation?: PageRotation;
    devicePixelRatio?: number;
  }) {
    active.get(canvas)?.handle?.cancel();
    // Page lookups can finish out of order, before there's a render handle to cancel.
    const request: RenderRequest = {};
    active.set(canvas, request);
    const isCurrent = () => active.get(canvas) === request;
    try {
      const page = await document.getPage(pageNumber);
      const { width, height } = page.getViewport(viewport);
      if (!isCurrent()) return { width, height, cancelled: true };

      const ratio = Math.max(1, Math.min(4, devicePixelRatio));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const canvasContext = canvas.getContext("2d");
      if (!canvasContext) throw new CanvasContextUnavailableError();

      request.handle = page.render({ ...viewport, canvasContext, transform: [ratio, 0, 0, ratio, 0, 0] });
      try {
        await request.handle.promise;
      } catch (error) {
        if (!isCurrent() && error instanceof Error && error.name === "RenderingCancelledException") {
          return { width, height, cancelled: true };
        }
        throw error;
      }
      return { width, height, cancelled: !isCurrent() };
    } finally {
      if (isCurrent()) active.delete(canvas);
    }
  }

  function cancelAll() {
    for (const request of active.values()) request.handle?.cancel();
    active.clear();
  }

  return { renderPage, cancelAll };
}

const POINTS_PER_INCH = 72;

export function computePrintPageStyle({ pageWidthPoints, pageHeightPoints, rotation = 0 }: {
  pageWidthPoints: number;
  pageHeightPoints: number;
  rotation?: PageRotation;
}) {
  const swap = rotation === 90 || rotation === 270;
  const widthInches = (swap ? pageHeightPoints : pageWidthPoints) / POINTS_PER_INCH;
  const heightInches = (swap ? pageWidthPoints : pageHeightPoints) / POINTS_PER_INCH;
  const orientation: "portrait" | "landscape" = widthInches > heightInches ? "landscape" : "portrait";
  return {
    widthInches, heightInches, orientation,
    cssPageRule: `@page { size: ${widthInches}in ${heightInches}in; margin: 0; }`,
  };
}
