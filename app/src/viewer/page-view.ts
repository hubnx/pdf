// The one module that knows pdf.js's viewer: continuous pages, their text, links and form fields. (Its mark editors:
// marks.ts.) The library loads first, because its viewer reads it from globalThis.
import { AnnotationMode } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "pdfjs-dist/legacy/web/pdf_viewer.css";
import { pdfjsDocumentOf, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import { words } from "../words.ts";
import { keepAnswers } from "./fields.ts";
import { askOnUse } from "./links.ts";
import { createMarks, type Marks, type MarksState } from "./marks.ts";
import { pinchPages } from "./pinch.ts";

const namedZooms = { automatic: "auto", "fit-width": "page-width", "fit-page": "page-fit" } as const;
type NamedZoom = keyof typeof namedZooms;
const names = Object.keys(namedZooms) as NamedZoom[];

/** A number is a share of the page's real size: 1 is 100%. */
export type Zoom = NamedZoom | number;

export interface PageViewState { currentPage: number; zoom: number; namedZoom?: NamedZoom | undefined }

export interface PageView {
  readonly pageCount: number;
  readonly marks: Marks;
  getState(): PageViewState;
  goToPage(pageNumber: number): void;
  setZoom(zoom: Zoom): void;
  /** Puts the keyboard on the pages, so arrows, Space and Page Down scroll them. */
  focus(): void;
  destroy(): void;
}

// pdf.js fetches a note's picture by the name the PDF gives the note, which could be any words of its writer. After the #
// that name never leaves the browser, and every note gets this one picture.
const notePicture = `${new URL("pdfjs-dist/web/images/annotation-note.svg", import.meta.url).href}#`;

/** Hands a link out of the PDF to the app instead of letting the browser follow it. */
class AskingLinkService extends PDFLinkService {
  readonly #onExternalLink: (url: string) => void;
  constructor({ eventBus, onExternalLink }: { eventBus: EventBus; onExternalLink: (url: string) => void }) {
    super({ eventBus });
    this.#onExternalLink = onExternalLink;
  }
  override addLinkAttributes(link: HTMLAnchorElement, url: string): void {
    link.href = link.title = url;
    askOnUse(link, () => this.#onExternalLink(url));
  }
}

export function showPages({ container, document, label, onChange, onMarksChange, onEdited, onExternalLink }: {
  container: HTMLElement;
  document: LoadedPdfDocument;
  /** What a screen reader calls the pages. */
  label: string;
  onChange: (state: PageViewState) => void;
  onMarksChange: (state: MarksState) => void;
  /** Called after the person filled in a field, or added, changed or removed a mark. */
  onEdited: () => void;
  onExternalLink: (url: string) => void;
}): PageView {
  const pdf = pdfjsDocumentOf(document);
  const scroller = container.ownerDocument.createElement("div");
  scroller.className = "page-scroller";
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", label);
  const pages = container.ownerDocument.createElement("div");
  pages.className = "pdfViewer";
  scroller.append(pages);
  container.append(scroller);

  const listeners = new AbortController();
  const eventBus = new EventBus();
  const linkService = new AskingLinkService({ eventBus, onExternalLink });
  // Aborting is the viewer's only way to drop its scroll and resize listeners; pdf.js's types leave the option out.
  const options = {
    container: scroller, viewer: pages, eventBus, linkService, imageResourcesPath: notePicture,
    annotationMode: AnnotationMode.ENABLE_FORMS, abortSignal: listeners.signal,
    // Otherwise a selected mark takes the pinch for itself and changes size.
    supportsPinchToZoom: false,
  };
  const viewer = new PDFViewer(options);
  linkService.setViewer(viewer);

  const namedZoom = () => names.find((name) => namedZooms[name] === viewer.currentScaleValue);
  const getState = () => ({ currentPage: viewer.currentPageNumber, zoom: viewer.currentScale, namedZoom: namedZoom() });
  const report = () => onChange(getState());
  const { signal } = listeners;
  pinchPages({ viewer, signal, onPinchEnd: report });
  const marks = createMarks({ viewer, eventBus, scroller, signal, onChange: onMarksChange, onEdited });
  scroller.addEventListener("input", onEdited, { signal });
  // pdf.js sends it to each field that a form's own Reset button changes, and to nothing round it.
  scroller.addEventListener("resetform", onEdited, { capture: true, signal });
  eventBus.on("pagesinit", () => { viewer.currentScaleValue = namedZooms.automatic; report(); }, { signal });
  eventBus.on("pagechanging", report, { signal });
  eventBus.on("scalechanging", report, { signal });
  keepAnswers({ pdf, eventBus, pages, cannotSave: words.reader.cannotSaveField, signal });
  linkService.setDocument(pdf);
  viewer.setDocument(pdf);

  // pdf.js fits the pages to the window only once. This fits them again when a phone is turned or the window changes size.
  // Setting the zoom closes the text box that is being typed in, even when it stays the same, and a phone's keyboard can be
  // what changed the size. So the pages wait until the typing has been over for a moment: the tap that ends it can open the next box.
  let waiting: ReturnType<typeof setTimeout> | undefined;
  function fit(wasTyping = false): void {
    const isTyping = !!scroller.ownerDocument.activeElement?.matches(".freeTextEditor [contenteditable=true]");
    waiting = isTyping || wasTyping ? setTimeout(fit, 400, isTyping) : undefined;
    const zoom = viewer.currentScaleValue;
    if (waiting === undefined && Number.isNaN(Number(zoom))) viewer.currentScaleValue = zoom;
  }
  const resized = new ResizeObserver(() => { if (waiting === undefined) fit(); viewer.update(); });
  // A scroll bar that comes and goes changes only the content box, and fitting to that might never settle.
  resized.observe(scroller, { box: "border-box" });
  signal.addEventListener("abort", () => { resized.disconnect(); clearTimeout(waiting); });

  return {
    pageCount: document.pageCount,
    marks,
    getState,
    goToPage(pageNumber) { viewer.currentPageNumber = Math.min(document.pageCount, Math.max(1, Math.round(pageNumber))); },
    setZoom(zoom) { viewer.currentScaleValue = typeof zoom === "number" ? String(zoom) : namedZooms[zoom]; },
    focus: () => scroller.focus(),
    destroy() {
      listeners.abort();
      viewer.setDocument(null);
      linkService.setDocument(null);
      scroller.remove();
    },
  };
}
