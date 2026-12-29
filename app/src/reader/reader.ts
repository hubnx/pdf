import "./reader.css";
import { PdfPasswordRequiredError, PdfTooLargeError } from "../document/pdf-errors.ts";
import { DEFAULT_MAX_PDF_BYTES, openPdfDocument, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import { makeFillAndSign } from "../fill-sign/panel.ts";
import { makeFile } from "../local-download/download.ts";
import type { SaveFile, ShareFile, ShareResult } from "../local-download/hand-over.ts";
import { openDialog } from "../shell/dialog.ts";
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

type CopyAction = { save: SaveFile } | { share: ShareFile };

async function shareCopy({ ownerDocument, file, share, signal }: {
  ownerDocument: Document;
  file: File;
  share: ShareFile;
  signal: AbortSignal;
}) {
  const result = await share(file);
  if (result !== "needs-press" || signal.aborted) return result;

  const element = elementMaker(ownerDocument);
  const cancel = element("button", { type: "button", class: "button-secondary" }, words.cancel);
  const send = element("button", { type: "button", class: "button-primary" }, words.reader.share);
  return new Promise<ShareResult>((resolve, reject) => {
    const dialog = openDialog({
      ownerDocument, title: words.reader.shareReady,
      body: [element("p", {}, file.name), element("div", { class: "dialog-actions" }, cancel, send)],
      onClose() { signal.removeEventListener("abort", dialog.close); resolve("dismissed"); },
    });
    signal.addEventListener("abort", dialog.close, { once: true });
    cancel.addEventListener("click", dialog.close);
    // The dialog's close event comes too late to count as part of the press.
    send.addEventListener("click", () => {
      if (!dialog.isOpen()) return;
      try { resolve(share(file)); } catch (error) { reject(error); }
      dialog.close();
    });
  });
}

/** Opens one PDF at a time into the container. */
export function createReader({ container, fillAndSign, signatures, now, save, share, onSaveNotice }: {
  container: HTMLElement;
  /** Where the tools that add to the pages go. */
  fillAndSign: HTMLElement;
  signatures: Signatures;
  save: SaveFile;
  share: ShareFile | null;
  /** Save and close can take the notice off the screen before the person sees it. */
  onSaveNotice?: (message: string) => void;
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
    const listeners = new AbortController();
    const { signal } = listeners;
    const notice = element("div", { role: "status" });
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
      onShare: share && (() => queueCopy({ share })),
      onSave: () => queueCopy({ save }),
    });
    let edits = 0;
    let savedEdits = 0;
    function hasChanges(): boolean {
      view.marks.finishEditing();
      return edits !== savedEdits;
    }
    type CopyProblem = "missing" | "old-answers" | "save" | "share";
    const copyProblems = new Map<CopyProblem, string>();
    function showCopyProblem(kind: CopyProblem, message: string): void {
      copyProblems.set(kind, message);
      showProblem([...copyProblems.values()].join(" "));
    }
    /** Closing must leave the PDF open for warnings from any copy in the queue. */
    async function makeCopy(action: CopyAction): Promise<boolean> {
      if (signal.aborted) return false;
      try {
        // pdf.js does it at Ctrl+S, but not with Caps Lock on, and a screen reader presses the button without leaving the box.
        view.marks.finishEditing();
        const saving = edits;
        const { bytes, missing, hasOldAnswers, leavesOutAnswers } = await document.saveCopy();
        if (signal.aborted) return false;
        const file = makeFile({ kind: "pdf", bytes, baseName: words.reader.copyName(fileName.replace(/\.pdf$/i, "")) });
        const result = "share" in action
          ? await shareCopy({ ownerDocument, file, share: action.share, signal })
          : await action.save(file);
        if (signal.aborted || result === "dismissed") return false;
        if (result === "needs-press") {
          showCopyProblem("share", words.reader.shareFailed);
          return false;
        }
        if (result === "in-downloads") {
          notice.replaceChildren(element("p", { class: "reader-status" }, words.reader.inDownloads));
          onSaveNotice?.(words.reader.inDownloads);
        }
        // What a copy misses, another would miss too: the person is told, and not asked to save it again.
        savedEdits = saving;
        if (missing.length > 0) showCopyProblem("missing", words.reader.missingFromCopy(missing));
        if (hasOldAnswers) showCopyProblem("old-answers", words.reader.oldAnswersInCopy);
        if (leavesOutAnswers) {
          note.textContent = words.reader.secondSetLeftOut;
          note.hidden = false;
        }
        return copyProblems.size === 0;
      } catch {
        if (signal.aborted) return false;
        if ("share" in action) {
          console.error("pdf.share_failed");
          showCopyProblem("share", words.reader.shareFailed);
          return false;
        }
        console.error("pdf.save_failed");
        const damaged = await document.findDamagedPage();
        if (!signal.aborted) showCopyProblem("save", damaged === null ? words.reader.saveFailed : words.reader.damagedPage(damaged));
        return false;
      }
    }
    let copying: Promise<boolean> | undefined;
    /** One copy after the other: pdf.js mixes up the parts of two that it makes at once. */
    function queueCopy(action: CopyAction): void {
      // A queued copy can start before the browser paints the previous copy's warning.
      if (!copying) {
        notice.replaceChildren();
        note.hidden = true;
        note.textContent = "";
        copyProblems.clear();
        showProblem(null);
      }
      const made = copying ? copying.then(() => makeCopy(action)) : makeCopy(action);
      copying = made;
      void made.finally(() => { if (copying === made) copying = undefined; });
    }
    async function askToClose(): Promise<boolean> {
      // During Save and close the person can still change the pages or ask for another copy.
      while (copying || hasChanges()) {
        if (copying) {
          if (!await copying || signal.aborted) return false;
          continue;
        }
        const answer = await askBeforeClosing({ ownerDocument, fileName });
        if (signal.aborted) return false;
        if (answer !== "save") return answer === "close";
        queueCopy({ save });
      }
      return true;
    }
    // One question at a time, whoever asks: the button, a dropped file or both.
    let asked: Promise<boolean> | undefined;
    mayClose = () => (asked ??= askToClose().finally(() => { asked = undefined; }));
    const tools = makeFillAndSign({ ownerDocument, getMarks: () => view.marks, signatures, now });
    container.replaceChildren(toolbar, notice, problem, note, pages);
    view = showPages({
      container: pages, document, label: words.reader.pages, onChange: showState, onMarksChange: tools.show,
      onEdited() { edits += 1; },
      onExternalLink: (url) => askBeforeOpeningLink({ ownerDocument, url }),
    });
    tools.show(view.marks.getState());
    fillAndSign.replaceChildren(tools.panel);
    // The browser asks in its own words when the tab closes or reloads.
    ownerDocument.defaultView!.addEventListener("beforeunload", (event) => {
      if (!copying && !hasChanges()) return;
      event.preventDefault();
      event.returnValue = true;
    }, { signal });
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
