import {
  getDocument, GlobalWorkerOptions, isValidExplicitDest, PasswordException, PasswordResponses, VerbosityLevel, version,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { saveCheckedCopy, type SavedCopy } from "./checked-copy.ts";
import {
  InvalidPdfError, PdfIncorrectPasswordError, PdfLoadFailedError, PdfPasswordRequiredError, PdfTooLargeError,
} from "./pdf-errors.ts";
import { hasPdfHeader } from "./pdf-header.ts";

export { hasPdfHeader };

export const DEFAULT_MAX_PDF_BYTES = 250 * 1024 * 1024;
// pdf.js's viewer makes an element for every page a PDF claims to have, so a false count in the millions freezes the window.
export const MAX_PDF_PAGES = 50_000;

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
  /** The PDF as it was, or a copy with the answers and marks, checked against them. That fails when any page is damaged: pdf.js reads them all. */
  saveCopy(): Promise<SavedCopy>;
  /** The number of the first page that can't be read, or null when all of them can. */
  findDamagedPage(): Promise<number | null>;
  destroy(): Promise<void>;
}

function outline(nodes: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>): PdfOutlineNode[] {
  return nodes.map(({ title, dest, url, items }) =>
    ({ title, destination: dest, url: url ?? null, items: outline(items) }));
}

const pdfjsDocuments = new WeakMap<LoadedPdfDocument, PDFDocumentProxy>();

/** pdf.js's own document, for viewer/page-view.ts alone: pdf.js's viewer draws nothing else. */
export function pdfjsDocumentOf(document: LoadedPdfDocument): PDFDocumentProxy {
  const pdf = pdfjsDocuments.get(document);
  if (!pdf) throw new TypeError("Only a document opened by openPdfDocument can be shown.");
  return pdf;
}

/** The password stays in memory while the PDF is open, since a locked PDF's copy is locked too. */
function wrapDocument({ pdf, password }: { pdf: PDFDocumentProxy; password: string | undefined }): LoadedPdfDocument {
  const pageCount = pdf.numPages;
  const document: LoadedPdfDocument = {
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
    saveCopy: () => saveCheckedCopy({
      pdf,
      reopen: async (bytes) => pdfjsDocumentOf(await openPdfDocument({ bytes, maxBytes: Infinity, ...(password !== undefined && { password }) })),
    }),
    async findDamagedPage() {
      // pdf.js keeps each page it has read, and its viewer reads the same ones.
      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
        if (!await pdf.getPage(pageNumber).catch(() => null)) return pageNumber;
      }
      return null;
    },
    destroy: () => pdf.loadingTask.destroy(),
  };
  pdfjsDocuments.set(document, pdf);
  return document;
}

/** Where pdf.js fetches its own files in a browser: Vite's own server has the package, a build ships them (pdfjs-files.ts). */
function pdfjsFileAddresses() {
  const folder = import.meta.env.DEV ? "node_modules/pdfjs-dist/" : `assets/pdfjs-${version}/`;
  const { href } = new URL(import.meta.env.BASE_URL + folder, document.baseURI);
  return { cMapUrl: `${href}cmaps/`, standardFontDataUrl: `${href}standard_fonts/`, wasmUrl: `${href}wasm/`, iccUrl: `${href}iccs/` };
}

const workerAddress = () => new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;

/**
 * Puts what most PDFs need, and the files given, into the browser's cache as soon as the app is open. To see that nothing is
 * uploaded, people turn their connection off before they open their first PDF.
 */
export async function fetchAhead(files: readonly string[]): Promise<void> {
  const { standardFontDataUrl, wasmUrl, iccUrl } = pdfjsFileAddresses();
  const get = async (address: string) => { await (await fetch(address, { priority: "low" })).arrayBuffer(); };
  // Every PDF needs the worker, so the rest doesn't take a slow connection from it.
  await get(workerAddress()).catch(() => {});
  await Promise.allSettled([
    ...["openjpeg.wasm", "jbig2.wasm", "qcms_bg.wasm"].map((name) => wasmUrl + name),
    ...["FoxitDingbats.pfb", "FoxitSymbol.pfb"].map((name) => standardFontDataUrl + name),
    `${iccUrl}CGATS001Compat-v2-micro.icc`,
    ...files,
  ].map(get));
}

export async function openPdfDocument({
  bytes, password, maxBytes = DEFAULT_MAX_PDF_BYTES, signal,
}: {
  bytes: Uint8Array;
  password?: string;
  maxBytes?: number;
  /** Aborted when nobody waits for the PDF any more, which stops the work on it. */
  signal?: AbortSignal;
  /** Ignored. Node tests already run without workers, and disabling them in a browser affects later opens. */
  disableWorker?: boolean;
}): Promise<LoadedPdfDocument> {
  if (bytes.byteLength > maxBytes) throw new PdfTooLargeError();
  if (!hasPdfHeader(bytes)) throw new InvalidPdfError();

  let task: ReturnType<typeof getDocument> | undefined;
  try {
    signal?.throwIfAborted();
    const inBrowser = typeof window !== "undefined";
    if (inBrowser) {
      GlobalWorkerOptions.workerSrc = workerAddress();
    }
    const options = {
      data: new Uint8Array(bytes), password, isEvalSupported: false, useSystemFonts: true,
      // pdf.js's warnings can quote the document.
      verbosity: VerbosityLevel.ERRORS,
      ...(inBrowser && pdfjsFileAddresses()),
    };
    task = getDocument(options);
    const stopped = new Promise<never>((_resolve, reject) => { signal?.addEventListener("abort", reject, { once: true }); });
    const opened = task.promise.then(async (pdf) => {
      if (pdf.numPages > MAX_PDF_PAGES) throw new PdfTooLargeError();
      // A damaged PDF can open and still have no page to show.
      await pdf.getPage(1);
      return pdf;
    });
    return wrapDocument({ pdf: await Promise.race([opened, stopped]), password });
  } catch (error) {
    await task?.destroy().catch(() => { throw new PdfLoadFailedError(); });
    if (error instanceof PasswordException) {
      if (error.code === PasswordResponses.NEED_PASSWORD) throw new PdfPasswordRequiredError();
      if (error.code === PasswordResponses.INCORRECT_PASSWORD) throw new PdfIncorrectPasswordError();
    }
    throw error instanceof PdfTooLargeError ? error : new PdfLoadFailedError();
  }
}
