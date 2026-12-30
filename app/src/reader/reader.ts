import "./reader.css";
import { PdfPasswordRequiredError, PdfTooLargeError } from "../document/pdf-errors.ts";
import { DEFAULT_MAX_PDF_BYTES, openPdfDocument, pdfjsDocumentOf, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import { makeFillAndSign } from "../fill-sign/panel.ts";
import { makeFile } from "../local-download/download.ts";
import type { SaveFile, ShareFile, ShareResult } from "../local-download/hand-over.ts";
import { openDialog } from "../shell/dialog.ts";
import { elementMaker } from "../shell/element.ts";
import type { Signatures } from "../signature/saved.ts";
import type { MarkEditor } from "../viewer/mark-editors.ts";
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
  showProblem(message: string): void;
  open(file: File, contents?: ArrayBuffer, previousSave?: string | null): Promise<OpenResult>;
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
  let reportProblem: ((message: string) => void) | undefined;
  let closeCurrent = () => {};

  function close(): void {
    closeCurrent();
    closeCurrent = () => {};
    mayClose = nothingToLose;
    reportProblem = undefined;
    container.replaceChildren();
    fillAndSign.replaceChildren();
  }

  /** Answers null when the person cancels at the password, or the PDF was closed meanwhile. */
  async function load({ file, contents, signal }: { file: File; contents: ArrayBuffer | undefined; signal: AbortSignal }): Promise<LoadedPdfDocument | null> {
    if (file.size > DEFAULT_MAX_PDF_BYTES) throw new PdfTooLargeError();
    const bytes = new Uint8Array(contents ?? await file.arrayBuffer());
    try {
      return await openPdfDocument({ bytes, signal });
    } catch (error) {
      if (!(error instanceof PdfPasswordRequiredError)) throw error;
      if (signal.aborted) return null;
      return askPassword({ ownerDocument, fileName: file.name, signal, open: (password) => openPdfDocument({ bytes, password, signal }) });
    }
  }

  function makeProblemLine(previousSave?: string | null) {
    const problem = element("p", { class: "reader-problem", role: "alert", hidden: true });
    const notice = element("div", { role: "status" });
    if (previousSave) notice.append(element("div", { class: "reader-note" },
      element("strong", {}, words.reader.previousPdf), element("div", {}, previousSave)));
    function showProblem(message: string | null): void {
      problem.textContent = message;
      problem.hidden = message === null;
    }
    reportProblem = showProblem;
    return { notice, problem, showProblem };
  }

  function show({ document, fileName, line }: { document: LoadedPdfDocument; fileName: string; line: ReturnType<typeof makeProblemLine> }): void {
    const { notice, problem, showProblem } = line;
    const listeners = new AbortController();
    const { signal } = listeners;
    const note = element("p", { class: "reader-note", role: "status", hidden: true });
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
    const keeping = new Set<ReturnType<Signatures["keep"]>>();
    const tools = makeFillAndSign({
      ownerDocument, getMarks: () => view.marks, now,
      signatures: {
        ...signatures,
        keep(signature) {
          const saved = signatures.keep(signature);
          keeping.add(saved);
          void saved.finally(() => keeping.delete(saved));
          return saved;
        },
      },
    });
    // Undo, Cut and Delete remove a mark from the copy. Scrolling its page away only removes it from the screen.
    function signatureMarks(): MarkEditor[] {
      const marks: MarkEditor[] = [];
      for (const [, mark] of pdfjsDocumentOf(document).annotationStorage) {
        if (mark.div?.classList.contains("signatureEditor")) marks.push(mark);
      }
      return marks;
    }
    // A mark keeps its editor when moved or resized. History rebuilds it from its ink in a new editor.
    const placements = new WeakMap<MarkEditor, string>();
    const inkBySignature = new Map<string, string>();
    const inkOf = (mark: MarkEditor) => JSON.stringify(mark.serialize(true)!.paths!.points);
    const choice = ".signature-choice";
    function unplacedSignature() {
      const choices = tools.panel.querySelectorAll<HTMLButtonElement>(choice);
      if (!choices.length) return;
      const saved = new Set(signatures.list().map(item => item.id));
      if (inkBySignature.size) {
        const restored = new Map<string, MarkEditor>();
        for (const mark of signatureMarks()) {
          const id = placements.get(mark);
          if (id) saved.add(id);
          else restored.set(inkOf(mark), mark);
        }
        for (const [id, ink] of inkBySignature) {
          const mark = restored.get(ink);
          if (mark) { placements.set(mark, id); saved.add(id); }
        }
      }
      return [...choices].find(button => !saved.has(button.dataset.id!));
    }
    function hasChanges(): boolean {
      view.marks.finishEditing();
      return edits !== savedEdits || keeping.size > 0 || !!unplacedSignature();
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
        }
        // Closing the phone's share sheet says nothing about whether the copy went anywhere.
        if (result !== "unknown") savedEdits = saving;
        if (missing.length > 0) showCopyProblem("missing", words.reader.missingFromCopy(missing));
        if (hasOldAnswers) showCopyProblem("old-answers", words.reader.oldAnswersInCopy);
        if (leavesOutAnswers) {
          note.textContent = words.reader.secondSetLeftOut;
          note.hidden = false;
        }
        onSaveNotice?.([notice.textContent, note.textContent].filter(Boolean).join(" "));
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
    let copyRun = 0;
    let failedCopyRun = 0;
    /** One copy after the other: pdf.js mixes up the parts of two that it makes at once. */
    function queueCopy(action: CopyAction): void {
      // A queued copy can start before the browser paints the previous copy's warning.
      if (!copying) {
        copyRun += 1;
        notice.replaceChildren();
        note.hidden = true;
        note.textContent = "";
        copyProblems.clear();
        showProblem(null);
      }
      const run = copyRun;
      const made = (copying ? copying.then(() => makeCopy(action)) : makeCopy(action)).then((ok) => {
        if (!ok) failedCopyRun = run;
        else if (failedCopyRun === run) failedCopyRun = 0;
        return ok;
      });
      copying = made;
      void made.finally(() => { if (copying === made) copying = undefined; });
    }
    async function askToClose(): Promise<boolean> {
      const runBefore = copyRun;
      // During Save and close the person can still change the pages or ask for another copy.
      while (!signal.aborted) {
        // What is wrong with a copy that is still being made is said on this page.
        if (copying) {
          if (!await copying) return false;
          continue;
        }
        // A copy can finish with a warning while closing waits on storage or a dialog.
        if (failedCopyRun > runBefore && failedCopyRun === copyRun) return false;
        // If storage fails, the drawing will be available only in this panel.
        if (keeping.size) {
          await Promise.all(keeping);
          continue;
        }
        if (!hasChanges()) return true;
        const dialog = ownerDocument.querySelector("dialog[open], dialog.dialog");
        if (dialog) {
          await new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
          continue;
        }
        const answer = await askBeforeClosing({ ownerDocument, fileName });
        if (signal.aborted) return false;
        if (answer !== "save") return answer === "close";
        const pending = unplacedSignature();
        if (pending) {
          fillAndSign.dispatchEvent(new Event("revealtools"));
          pending.focus();
          if (pending.getAttribute("aria-pressed") !== "true") pending.dispatchEvent(new MouseEvent("click", { detail: 1 }));
          showProblem(words.fillAndSign.placingSignature);
          return false;
        }
        queueCopy({ save });
      }
      return false;
    }
    // One question at a time, whoever asks: the button, a dropped file or both.
    let asked: Promise<boolean> | undefined;
    mayClose = () => (asked ??= askToClose().finally(() => { asked = undefined; }));
    container.replaceChildren(toolbar, notice, problem, note, pages);
    // A page click clears the ink tool before the viewer reports the edit. A keyboard choice places it directly.
    let placing: { id: string; before: Set<MarkEditor> } | undefined;
    function trackPlacement(id: string | undefined) {
      placing = id ? { id, before: new Set(signatureMarks()) } : undefined;
    }
    pages.addEventListener("click", () => {
      trackPlacement(view.marks.getState().tool?.kind === "ink"
        ? tools.panel.querySelector<HTMLElement>(`${choice}[aria-pressed="true"]`)?.dataset.id : undefined);
    }, { capture: true });
    tools.panel.addEventListener("click", event => {
      trackPlacement(event.detail === 0 && event.target instanceof Element ? event.target.closest<HTMLElement>(choice)?.dataset.id : undefined);
    }, { capture: true });
    ownerDocument.addEventListener("keydown", event => {
      if (event.key === "Escape") placing = undefined;
    }, { capture: true, signal });
    view = showPages({
      container: pages, document, label: words.reader.pages, onChange: showState,
      onMarksChange(state) {
        tools.show(state);
        if (state.tool?.kind !== "ink" && problem.textContent === words.fillAndSign.placingSignature) showProblem(null);
      },
      onEdited() {
        edits += 1;
        if (!placing) return;
        const { id, before } = placing;
        placing = undefined;
        const [added, other] = signatureMarks().filter(mark => !before.has(mark));
        if (added && !other && !view.marks.getState().tool) {
          placements.set(added, id);
          inkBySignature.set(id, inkOf(added));
        }
      },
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
    showProblem: (message) => reportProblem?.(message),
    async open(file, contents, previousSave) {
      close();
      const opening = new AbortController();
      const { signal } = opening;
      closeCurrent = () => opening.abort();
      const line = makeProblemLine(previousSave);
      container.replaceChildren(element("p", { class: "reader-status", role: "status" }, words.reader.opening), line.notice, line.problem);
      let document: LoadedPdfDocument | null = null;
      try {
        document = await load({ file, contents, signal });
        if (signal.aborted) {
          await document?.destroy();
          return { status: "replaced" };
        }
        if (!document) {
          close();
          return { status: "cancelled" };
        }
        show({ document, fileName: file.name, line });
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
