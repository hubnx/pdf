import {
  getDocument, GlobalWorkerOptions, isValidExplicitDest, PasswordException, PasswordResponses, VerbosityLevel, version,
  type PDFDocumentProxy,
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

/** A page, and the place on it as the PDF writes it: `[page, how to show it, …where]`. */
export interface PdfPlace { pageNumber: number; position: readonly unknown[] }

export interface LoadedPdfDocument {
  pageCount: number;
  getPageLabels(): Promise<readonly string[] | null>;
  getOutline(): Promise<readonly PdfOutlineNode[]>;
  /** Where a link or a line of the contents leads, or null when the PDF doesn't have that place. */
  resolveDestination(destination: unknown): Promise<PdfPlace | null>;
  saveBytes(): Promise<Uint8Array>;
  destroy(): Promise<void>;
}

function outline(nodes: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>): PdfOutlineNode[] {
  return nodes.map(({ title, dest, url, items }) =>
    ({ title, destination: dest, url: url ?? null, items: outline(items) }));
}

function wrapDocument(pdf: PDFDocumentProxy): LoadedPdfDocument {
  const pageCount = pdf.numPages;
  return {
    pageCount,
    getPageLabels: () => pdf.getPageLabels(),
    async getOutline() {
      return outline(await pdf.getOutline() ?? []);
    },
    async resolveDestination(destination) {
      const position = typeof destination === "string" ? await pdf.getDestination(destination) : destination;
      if (!Array.isArray(position) || !isValidExplicitDest(position)) return null;
      const [page] = position;
      const index = typeof page === "number" ? page : await pdf.getPageIndex(page);
      return index >= 0 && index < pageCount ? { pageNumber: index + 1, position } : null;
    },
    saveBytes: () => pdf.saveDocument(),
    destroy: () => pdf.loadingTask.destroy(),
  };
}

/** Where pdf.js fetches its own files in a browser: Vite's own server has the package, a build ships them (pdfjs-files.ts). */
function pdfjsFileAddresses() {
  const folder = import.meta.env.DEV ? "node_modules/pdfjs-dist/" : `assets/pdfjs-${version}/`;
  const { href } = new URL(import.meta.env.BASE_URL + folder, document.baseURI);
  return { cMapUrl: `${href}cmaps/`, standardFontDataUrl: `${href}standard_fonts/`, wasmUrl: `${href}wasm/`, iccUrl: `${href}iccs/` };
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
    const inBrowser = typeof window !== "undefined";
    if (inBrowser) {
      GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
    }
    const options = {
      data: new Uint8Array(bytes), password, isEvalSupported: false, useSystemFonts: true,
      // pdf.js's warnings can quote the document.
      verbosity: VerbosityLevel.ERRORS,
      ...(inBrowser && pdfjsFileAddresses()),
    };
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
