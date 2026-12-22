import {
  getDocument, GlobalWorkerOptions, isValidExplicitDest, PasswordException, PasswordResponses,
  type PDFDocumentProxy, type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  InvalidPdfError, PdfIncorrectPasswordError, PdfLoadFailedError, PdfPasswordRequiredError, PdfTooLargeError,
} from "./pdf-errors.ts";
import { hasPdfHeader } from "./pdf-header.ts";

export { hasPdfHeader };

export const DEFAULT_MAX_PDF_BYTES = 250 * 1024 * 1024;

export interface PdfOutlineNode {
  title: string;
  destination: unknown;
  url: string | null;
  items: readonly PdfOutlineNode[];
}

interface ViewportOptions { scale: number; rotation?: number }
export interface PdfPageViewport {
  width: number;
  height: number;
  scale: number;
  rotation: number;
  transform: readonly number[];
}
export interface PdfRenderHandle { promise: Promise<void>; cancel(): void }

export interface PdfTextItem {
  text: string;
  hasEOL: boolean;
  transform: readonly number[];
  width: number;
  height: number;
}

export interface PdfAnnotationRecord {
  id: string;
  subtype: string;
  rect: [number, number, number, number];
  url?: string;
  destination?: unknown;
}

export interface LoadedPdfPage {
  pageNumber: number;
  getViewport(options: ViewportOptions): PdfPageViewport;
  render(options: ViewportOptions & {
    canvasContext: CanvasRenderingContext2D;
    transform?: readonly number[];
  }): PdfRenderHandle;
  getTextItems(): Promise<readonly PdfTextItem[]>;
  getAnnotations(): Promise<readonly PdfAnnotationRecord[]>;
}

export interface LoadedPdfDocument {
  pageCount: number;
  getPageLabels?(): Promise<readonly string[] | null>;
  getPage(pageNumber: number): Promise<LoadedPdfPage>;
  getOutline(): Promise<readonly PdfOutlineNode[]>;
  resolveDestinationPageNumber(destination: unknown): Promise<number | null>;
  saveBytes(): Promise<Uint8Array>;
  destroy(): Promise<void>;
}

function wrapPage(page: PDFPageProxy): LoadedPdfPage {
  return {
    pageNumber: page.pageNumber,
    getViewport: options => page.getViewport(options),
    render({ canvasContext, transform, ...options }) {
      const task = page.render({
        canvas: null, canvasContext, viewport: page.getViewport(options), transform: transform?.slice(),
      });
      return { promise: task.promise, cancel: () => task.cancel() };
    },
    async getTextItems() {
      const { items } = await page.getTextContent();
      return items.filter(item => "str" in item).map(({ str, hasEOL, transform, width, height }) =>
        ({ text: str, hasEOL, transform, width, height }));
    },
    async getAnnotations() {
      return (await page.getAnnotations()).map(({ id, subtype, rect, url, dest }) => {
        const record: PdfAnnotationRecord = { id, subtype, rect };
        if (url) record.url = url;
        if (dest != null) record.destination = dest;
        return record;
      });
    },
  };
}

function outline(nodes: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>): PdfOutlineNode[] {
  return nodes.map(({ title, dest, url, items }) =>
    ({ title, destination: dest, url: url ?? null, items: outline(items) }));
}

export function assertPageInRange(pageNumber: number, pageCount: number): void {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
    throw new RangeError("Page number is outside this PDF.");
  }
}

function wrapDocument(pdf: PDFDocumentProxy): LoadedPdfDocument {
  const pageCount = pdf.numPages;
  return {
    pageCount,
    getPageLabels: () => pdf.getPageLabels(),
    async getPage(pageNumber) {
      assertPageInRange(pageNumber, pageCount);
      return wrapPage(await pdf.getPage(pageNumber));
    },
    async getOutline() {
      return outline(await pdf.getOutline() ?? []);
    },
    async resolveDestinationPageNumber(destination) {
      const target = typeof destination === "string" ? await pdf.getDestination(destination) : destination;
      if (!Array.isArray(target) || !isValidExplicitDest(target)) return null;
      const [page] = target;
      const index = typeof page === "number" ? page : await pdf.getPageIndex(page);
      return index >= 0 && index < pageCount ? index + 1 : null;
    },
    saveBytes: () => pdf.saveDocument(),
    destroy: () => pdf.loadingTask.destroy(),
  };
}

export async function openPdfDocument({
  bytes, password, maxBytes = DEFAULT_MAX_PDF_BYTES,
}: {
  bytes: Uint8Array;
  password?: string;
  maxBytes?: number;
  /** Ignored. Node tests already run without workers, and disabling them in a browser affects later opens. */
  disableWorker?: boolean;
}): Promise<LoadedPdfDocument> {
  if (bytes.byteLength > maxBytes) throw new PdfTooLargeError();
  if (!hasPdfHeader(bytes)) throw new InvalidPdfError();

  let task: ReturnType<typeof getDocument> | undefined;
  try {
    if (typeof window !== "undefined") {
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
    }
    const options = { data: new Uint8Array(bytes), password, isEvalSupported: false, useSystemFonts: true };
    task = getDocument(options);
    return wrapDocument(await task.promise);
  } catch (error) {
    await task?.destroy().catch(() => { throw new PdfLoadFailedError(); });
    if (error instanceof PasswordException) {
      if (error.code === PasswordResponses.NEED_PASSWORD) throw new PdfPasswordRequiredError();
      if (error.code === PasswordResponses.INCORRECT_PASSWORD) throw new PdfIncorrectPasswordError();
    }
    throw new PdfLoadFailedError();
  }
}
