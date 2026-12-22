// The one module that knows pdf.js's viewer: continuous pages, their text, links and form fields. The library loads
// first, because its viewer reads it from globalThis.
import { AnnotationMode } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "pdfjs-dist/legacy/web/pdf_viewer.css";
import { pdfjsDocumentOf, type LoadedPdfDocument } from "../document/pdf-loader.ts";

/** A number is a share of the page's real size: 1 is 100%. */
export type Zoom = "automatic" | "fit-width" | "fit-page" | number;

export interface PageViewState { currentPage: number; zoom: number }

export interface PageView {
  readonly pageCount: number;
  getState(): PageViewState;
  goToPage(pageNumber: number): void;
  setZoom(zoom: Zoom): void;
  destroy(): void;
}

// pdf.js fetches a note's picture by the name the PDF gives the note, which could be any words of its writer. After the #
// that name never leaves the browser, and every note gets this one picture.
const notePicture = `${new URL("pdfjs-dist/web/images/annotation-note.svg", import.meta.url).href}#`;

const namedZooms = { automatic: "auto", "fit-width": "page-width", "fit-page": "page-fit" } as const;

export function showPages({ container, document, onChange }: {
  container: HTMLElement;
  document: LoadedPdfDocument;
  onChange: (state: PageViewState) => void;
}): PageView {
  const pdf = pdfjsDocumentOf(document);
  const scroller = container.ownerDocument.createElement("div");
  scroller.className = "page-scroller";
  scroller.tabIndex = 0;
  const pages = container.ownerDocument.createElement("div");
  pages.className = "pdfViewer";
  scroller.append(pages);
  container.append(scroller);

  const listeners = new AbortController();
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus });
  // A link out of the PDF opens nothing until the person has seen its whole address (link-consent), which isn't joined yet.
  linkService.externalLinkEnabled = false;
  // Aborting is the viewer's only way to drop its scroll and resize listeners; pdf.js's types leave the option out.
  const options = {
    container: scroller, viewer: pages, eventBus, linkService, imageResourcesPath: notePicture,
    annotationMode: AnnotationMode.ENABLE_FORMS, abortSignal: listeners.signal,
  };
  const viewer = new PDFViewer(options);
  linkService.setViewer(viewer);

  const getState = () => ({ currentPage: viewer.currentPageNumber, zoom: viewer.currentScale });
  const report = () => onChange(getState());
  const { signal } = listeners;
  eventBus.on("pagesinit", () => { viewer.currentScaleValue = namedZooms.automatic; report(); }, { signal });
  eventBus.on("pagechanging", report, { signal });
  eventBus.on("scalechanging", report, { signal });
  linkService.setDocument(pdf);
  viewer.setDocument(pdf);

  // pdf.js fits the pages to the window only once. This fits them again when a phone is turned or the window changes size.
  const resized = new ResizeObserver(() => {
    const zoom = viewer.currentScaleValue;
    if (Number.isNaN(Number(zoom))) viewer.currentScaleValue = zoom;
    viewer.update();
  });
  // A scroll bar that comes and goes changes only the content box, and fitting to that might never settle.
  resized.observe(scroller, { box: "border-box" });
  signal.addEventListener("abort", () => resized.disconnect());

  return {
    pageCount: document.pageCount,
    getState,
    goToPage(pageNumber) { viewer.currentPageNumber = Math.min(document.pageCount, Math.max(1, Math.round(pageNumber))); },
    setZoom(zoom) { viewer.currentScaleValue = typeof zoom === "number" ? String(zoom) : namedZooms[zoom]; },
    destroy() {
      listeners.abort();
      viewer.setDocument(null);
      linkService.setDocument(null);
      scroller.remove();
    },
  };
}
