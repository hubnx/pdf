import "./reader.css";
import { PdfPasswordRequiredError, PdfTooLargeError } from "../document/pdf-errors.ts";
import { DEFAULT_MAX_PDF_BYTES, openPdfDocument, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import { makeFillAndSign } from "../fill-sign/panel.ts";
import { startDownload } from "../local-download/download.ts";
import { elementMaker } from "../shell/element.ts";
import type { Signatures } from "../signature/saved.ts";
import { showPages, type PageView } from "../viewer/page-view.ts";
import { words } from "../words.ts";
import { askBeforeClosing } from "./close-dialog.ts";
import { askBeforeOpeningLink } from "./link-dialog.ts";
import { askPassword } from "./password-dialog.ts";
import { makeToolbar } from "./toolbar.ts";

export type OpenResult = { status: "open" | "cancelled" | "replaced" } | { status: "failed"; message: string };

export interface Reader {
  /** Whether the open PDF may go. With changes that aren't in a file yet, the person decides. */
  mayClose(): Promise<boolean>;
  open(file: File): Promise<OpenResult>;
  close(): void;
}

function messageFor(error: unknown): string {
  const known = error instanceof Error && "userMessage" in error ? error.userMessage : undefined;
  return typeof known === "string" ? known : words.reader.openFailed;
}

/** Opens one PDF at a time into the container. Its bytes and pages never leave this window. */
export function createReader({ container, fillAndSign, signatures, now }: {
  container: HTMLElement;
  /** Where the tools that add to the pages go. */
  fillAndSign: HTMLElement;
  signatures: Signatures;
  now: () => Date;
}): Reader {
  const { ownerDocument } = container;
  const element = elementMaker(ownerDocument);
  const nothingToLose = async () => true;
  let mayClose: () => Promise<boolean> = nothingToLose;
  let closeCurrent = () => {};

  function close(): void {
    closeCurrent();
    closeCurrent = () => {};
    mayClose = nothingToLose;
    container.replaceChildren();
    fillAndSign.replaceChildren();
  }

  /** Answers null when the person cancels at the password, or the PDF was closed meanwhile. */
  async function load({ file, signal }: { file: File; signal: AbortSignal }): Promise<LoadedPdfDocument | null> {
    if (file.size > DEFAULT_MAX_PDF_BYTES) throw new PdfTooLargeError();
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      return await openPdfDocument({ bytes, signal });
    } catch (error) {
      if (!(error instanceof PdfPasswordRequiredError)) throw error;
      if (signal.aborted) return null;
      return askPassword({ ownerDocument, fileName: file.name, signal, open: (password) => openPdfDocument({ bytes, password, signal }) });
    }
  }

  function show({ document, fileName }: { document: LoadedPdfDocument; fileName: string }): void {
    const problem = element("p", { class: "reader-problem", role: "alert", hidden: true });
    const note = element("p", { class: "reader-note", role: "status", hidden: true });
    function showProblem(message: string | null): void {
      problem.textContent = message;
      problem.hidden = message === null;
    }
    // Said before the person fills in a form that can't be saved.
    void document.findDamagedPage().then((damaged) => { if (damaged !== null) showProblem(words.reader.damagedPage(damaged)); });
    const pages = element("div", { class: "reader-pages" });
    // Sent when the person presses a form's own Reset button: see fields.ts.
    pages.addEventListener("cannotreset", () => showProblem(words.reader.cannotReset));
    let view: PageView;
    const { toolbar, show: showState } = makeToolbar({
      ownerDocument,
      pageCount: document.pageCount,
      getView: () => view,
      onDownload: () => { void download(); },
    });
    let edits = 0;
    let downloadedEdits = 0;
    function hasChanges(): boolean {
      view.marks.finishEditing();
      return edits !== downloadedEdits;
    }
    /** Answers whether all is well with the copy. Otherwise the page says what isn't. */
    async function makeCopy(): Promise<boolean> {
      showProblem(null);
      note.hidden = true;
      note.textContent = "";
      try {
        // pdf.js does it at Ctrl+S, but not with Caps Lock on, and a screen reader presses the button without leaving the box.
        view.marks.finishEditing();
        const saving = edits;
        const { bytes, missing, hasOldAnswers, leavesOutAnswers } = await document.saveCopy();
        startDownload({ document: ownerDocument, kind: "pdf", bytes, baseName: words.reader.copyName(fileName.replace(/\.pdf$/i, "")) });
        // What a copy misses, another would miss too: the person is told, and not asked to download it again.
        downloadedEdits = saving;
        const problems = [missing.length > 0 && words.reader.missingFromCopy(missing), hasOldAnswers && words.reader.oldAnswersInCopy].filter(Boolean);
        showProblem(problems.join(" ") || null);
        if (leavesOutAnswers) {
          note.textContent = words.reader.secondSetLeftOut;
          note.hidden = false;
        }
        return problems.length === 0;
      } catch (error) {
        console.error("pdf.download_failed", error instanceof Error ? error.name : typeof error);
        const damaged = await document.findDamagedPage();
        showProblem(damaged === null ? words.reader.downloadFailed : words.reader.damagedPage(damaged));
        return false;
      }
    }
    let copying: Promise<boolean> | undefined;
    /** One copy after the other: pdf.js mixes up the parts of two that it makes at once. */
    function download(): Promise<boolean> {
      const made = copying ? copying.then(makeCopy) : makeCopy();
      copying = made;
      void made.finally(() => { if (copying === made) copying = undefined; });
      return made;
    }
    async function askToClose(): Promise<boolean> {
      // What is wrong with a copy that is still being made is said on this page.
      while (copying) if (!await copying) return false;
      // What the person changes while the copy is being made isn't in it, so they're asked again.
      while (hasChanges()) {
        const answer = await askBeforeClosing({ ownerDocument, fileName });
        if (answer === "close") return true;
        if (answer === "keep-working" || !await download()) return false;
      }
      return true;
    }
    // One question at a time, whoever asks: the button, a dropped file or both.
    let asked: Promise<boolean> | undefined;
    mayClose = () => (asked ??= askToClose().finally(() => { asked = undefined; }));
    const tools = makeFillAndSign({ ownerDocument, getMarks: () => view.marks, signatures, now });
    container.replaceChildren(toolbar, problem, note, pages);
    view = showPages({
      container: pages, document, label: words.reader.pages, onChange: showState, onMarksChange: tools.show,
      onEdited() { edits += 1; },
      onExternalLink: (url) => askBeforeOpeningLink({ ownerDocument, url }),
    });
    tools.show(view.marks.getState());
    fillAndSign.replaceChildren(tools.panel);
    const listeners = new AbortController();
    // The browser asks in its own words when the tab closes or reloads.
    ownerDocument.defaultView!.addEventListener("beforeunload", (event) => {
      if (!copying && !hasChanges()) return;
      event.preventDefault();
      event.returnValue = true;
    }, { signal: listeners.signal });
    closeCurrent = () => {
      listeners.abort();
      view.destroy();
      document.destroy().catch(() => { console.error("pdf.close_failed"); });
    };
    view.focus();
  }

  return {
    mayClose: () => mayClose(),
    async open(file) {
      close();
      const opening = new AbortController();
      const { signal } = opening;
      closeCurrent = () => opening.abort();
      container.replaceChildren(element("p", { class: "reader-status", role: "status" }, words.reader.opening));
      let document: LoadedPdfDocument | null = null;
      try {
        document = await load({ file, signal });
        if (signal.aborted) {
          await document?.destroy();
          return { status: "replaced" };
        }
        if (!document) {
          close();
          return { status: "cancelled" };
        }
        show({ document, fileName: file.name });
        return { status: "open" };
      } catch (error) {
        document?.destroy().catch(() => { console.error("pdf.close_failed"); });
        if (signal.aborted) return { status: "replaced" };
        close();
        return { status: "failed", message: messageFor(error) };
      }
    },
    close,
  };
}
