// Undo and Redo for marks. pdf.js's own steps go wrong once a mark's page has left the screen or the zoom has changed, and
// miss a text box that its writer empties. Here a step is the list of all marks as they were, and going to one puts them back.
import { AnnotationEditorLayer, AnnotationEditorType, AnnotationEditorUIManager, DrawLayer, FeatureTest } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { takesWords } from "../keys/takes-words.ts";
import { focusMarks, isOnMark, type MarkCopy, type MarkEditor, type MarkLayer } from "./mark-editors.ts";

/** A mark as it was. It stays the same object in every step in which it doesn't change. */
interface KeptMark { copy: MarkCopy; box: Pick<MarkEditor, "x" | "y" | "width" | "height"> }

export interface MarkHistory {
  undo(): Promise<void>;
  redo(): Promise<void>;
  /** Ends a sizing by keys, and takes in a move by arrow keys at once: pdf.js tells of it a second after the last one. */
  settle(): void;
}

const histories = new WeakMap<AnnotationEditorUIManager, MarkHistory>();
const { prototype } = AnnotationEditorUIManager;
// A mark's own keys call these.
prototype.undo = function (this: AnnotationEditorUIManager) { void histories.get(this)?.undo(); };
prototype.redo = function (this: AnnotationEditorUIManager) { void histories.get(this)?.redo(); };

/** How many changes can be taken back. */
const mostChanges = 200;

const looksOf = ({ color, opacity, value }: MarkCopy) => JSON.stringify([color, opacity, value]);
/** A new thickness or letter size changes the box as well. pdf.js rounds as it goes, so places less than a hundredth of a point apart are the same. */
const isSame = (one: MarkCopy, other: MarkCopy) =>
  looksOf(one) === looksOf(other) && one.rect.every((side, index) => Math.abs(side - other.rect[index]!) < 0.01);

/** Call it before the first page is drawn. */
export function keepHistory({ manager, viewer, scroller, signal, layerOnScreen, onChange }: {
  manager: AnnotationEditorUIManager;
  viewer: PDFViewer;
  scroller: HTMLElement;
  signal: AbortSignal;
  /** Waits until the page on screen is drawn, and answers undefined when the reader moves on. */
  layerOnScreen: () => Promise<MarkLayer | undefined>;
  /** Called with each new step, and after each Undo and Redo. */
  onChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
}): MarkHistory {
  /** Every mark as it is in the last step, the later ones on top of the earlier. Null until it's in one. */
  const marks = new Map<MarkEditor, KeptMark | null>();
  const steps: KeptMark[][] = [[]];
  let at = 0;
  let isAsked = false;

  const report = () => onChange({ canUndo: at > 0, canRedo: at < steps.length - 1 });

  /**
   * The pointer that moves or sizes a mark in pdf.js, from pressing to letting go. The mark's box has changed by then and
   * its ink hasn't. The same goes for one that is being sized by keys.
   */
  let holder: number | null = null;
  const { ownerDocument } = scroller;
  const isSizedByKeys = () => ownerDocument.activeElement?.matches(".resizer") === true;
  const endSizing = () => { if (isSizedByKeys()) ownerDocument.activeElement!.closest<HTMLElement>(".annotationEditorLayer > div")!.focus(); };

  /** Page by page. */
  function marksNow(): KeptMark[] {
    const now = [...marks].flatMap(([editor, kept]) => {
      const copy = editor.serialize(true);
      // A text box keeps its last words until its writer is done with it.
      if (!copy || copy.value === "") return kept ? [kept] : [];
      if (kept && isSame(kept.copy, copy)) return [kept];
      const { x, y, width, height } = editor;
      const mark = { copy, box: { x, y, width, height } };
      marks.set(editor, mark);
      return [mark];
    });
    return now.sort((one, other) => one.copy.pageIndex - other.copy.pageIndex);
  }

  function record(): void {
    isAsked = false;
    // A PDF that closes ends the typing in it.
    if (signal.aborted || holder !== null || isSizedByKeys()) return;
    const now = marksNow();
    const last = steps[at]!;
    if (now.length === last.length && now.every((mark, index) => mark === last[index])) return;
    steps.splice(at + 1, Infinity, now);
    // The first step is how the marks were before the oldest change.
    if (steps.length > mostChanges + 1) steps.shift();
    at = steps.length - 1;
    report();
  }

  /** All that one event changes is one step. */
  function recordAfterwards(): void {
    if (isAsked) return;
    isAsked = true;
    queueMicrotask(record);
  }

  const { addEditor, removeEditor, setSelected, toggleSelected } = manager;
  manager.addCommands = ({ cmd, mustExec }: { cmd: () => void; mustExec: boolean }) => {
    if (mustExec) cmd();
    recordAfterwards();
  };
  manager.addEditor = (editor) => {
    const mark = editor as unknown as MarkEditor;
    addEditor.call(manager, editor);
    // Its page is on screen again. pdf.js missed a zoom in between, and the next move would shrink the ink.
    if (marks.has(mark)) mark.onScaleChanging?.();
    else marks.set(mark, null);
  };
  manager.removeEditor = (editor) => {
    removeEditor.call(manager, editor);
    marks.delete(editor as unknown as MarkEditor);
    recordAfterwards();
  };
  // Whatever the person does before pdf.js tells of a move by arrow keys is another step.
  const recordMove = () => { if (!isAsked) record(); };
  manager.setSelected = (editor) => { recordMove(); setSelected.call(manager, editor); };
  manager.toggleSelected = (editor) => { recordMove(); toggleSelected.call(manager, editor); };
  function settle(): void {
    endSizing();
    record();
  }
  const { defaultView } = ownerDocument;
  defaultView!.addEventListener("pointerdown", ({ pointerId, button, ctrlKey, target }) => {
    // The keyboard would leave the handle only after this, when the mark is held.
    settle();
    // A Mac opens a menu on a click with Ctrl.
    const isHeld = button === 0 && !(ctrlKey && FeatureTest.platform.isMac) && isOnMark(target);
    holder = isHeld ? pointerId : null;
  }, { capture: true, signal });
  defaultView!.addEventListener("pointerup", () => { holder = null; }, { signal });
  // The browser has taken a touch over for scrolling, or the person has gone to another window and may let go there. pdf.js
  // never hears of either, and would go on moving the mark, or select it at the next tap.
  for (const end of ["pointercancel", "blur"]) defaultView!.addEventListener(end, () => {
    if (holder === null) return;
    const { hasSelection } = manager;
    defaultView!.dispatchEvent(new PointerEvent("pointerup", { pointerId: holder }));
    if (!hasSelection) manager.unselectAll();
  }, { signal });
  defaultView!.addEventListener("keydown", (event) => {
    // While one of a mark's handles has the keyboard pdf.js hears only the keys for sizing, and an Undo would do nothing.
    if ((event.ctrlKey || event.metaKey) && event.key.length === 1) endSizing();
    // A mark that is being dragged or sized has to be let go first.
    if (holder !== null) event.stopPropagation();
    else if (!event.key.startsWith("Arrow") && !takesWords(event.target)) recordMove();
  }, { capture: true, signal });

  /** A page has a layer for its marks only while it's on screen. This one is for making a mark on any page. */
  async function looseLayer(pageIndex: number): Promise<MarkLayer> {
    const viewport = (await viewer.pdfDocument!.getPage(pageIndex + 1)).getViewport({ scale: 1, dontFlip: true });
    const drawLayer = new DrawLayer({ pageIndex });
    drawLayer.setParent(document.createElement("div"));
    const { addLayer } = manager;
    manager.addLayer = () => {};
    try {
      return new AnnotationEditorLayer({ uiManager: manager, pageIndex, div: document.createElement("div"), viewport, drawLayer } as never) as unknown as MarkLayer;
    } finally { manager.addLayer = addLayer; }
  }

  /** Makes a mark as it was. Answers how to put it on its page. */
  async function remake(mark: KeptMark): Promise<() => void> {
    const { copy, box } = mark;
    const layer = await looseLayer(copy.pageIndex);
    // pdf.js fills a text box with its words only when it's a pasted one, and then moves it by its own size.
    const isText = copy.annotationType === AnnotationEditorType.FREETEXT;
    const editor = (await layer.deserialize({ ...copy, isCopy: isText }))!;
    return () => {
      layer.addOrRebuild(editor);
      if (isText) Object.assign(editor, box);
      // From here on it's a mark whose page left the screen, and pdf.js puts it on its page if that is there.
      editor.setParent(null);
      editor.isAttachedToDOM = false;
      manager.rebuild(editor as never);
      marks.set(editor, mark);
    };
  }

  /** Answers how to make a page's marks those of a step. What lies on top of a change is put back as well, to lie on top again. */
  async function remakePage(pageIndex: number, target: readonly KeptMark[]): Promise<() => void> {
    const now = [...marks].filter(([, kept]) => kept?.copy.pageIndex === pageIndex);
    const next = target.filter(({ copy }) => copy.pageIndex === pageIndex);
    let same = 0;
    while (same < next.length && now[same]?.[1] === next[same]) same += 1;
    const puts = await Promise.all(next.slice(same).map(remake));
    return () => {
      for (const [editor] of now.slice(same)) editor.remove();
      for (const put of puts) put();
    };
  }

  let shows = 0;
  /** The reader may have scrolled away from what an Undo changes. */
  async function show(changed: ReadonlySet<KeptMark>, pageIndex: number, hadKeyboard: boolean): Promise<void> {
    const turn = (shows += 1);
    // A new mark of some kinds selects itself.
    manager.unselectAll();
    const layer: MarkLayer | undefined = manager.getLayer(pageIndex);
    if (!layer || layer.div.hidden) {
      viewer.currentPageNumber = pageIndex + 1;
      // By then the person may have gone on: to another page, to the next Undo, or to a mark that is selected now.
      if (!(await layerOnScreen()) || turn !== shows || manager.hasSelection) return;
    }
    const back = [...marks].flatMap(([editor, kept]) => (kept && editor.parent && changed.has(kept) ? [editor] : []));
    for (const editor of back) manager.toggleSelected(editor as never);
    back[0]?.div.scrollIntoView({ block: "nearest" });
    if (hadKeyboard) { if (back.length > 0) focusMarks(back); else scroller.focus(); }
  }

  async function go(by: 1 | -1): Promise<void> {
    if (holder !== null || signal.aborted) return;
    const { activeElement } = ownerDocument;
    const hadKeyboard = activeElement instanceof HTMLElement && activeElement.closest(".annotationEditorLayer") !== null;
    // That ends typing, and sizing by keys. pdf.js would hand the keyboard of a mark that goes to the page on screen.
    if (hadKeyboard) activeElement.blur();
    record();
    const before = steps[at]!;
    const target = steps[at + by];
    if (!target) { if (hadKeyboard) activeElement.focus(); return; }
    const pages = new Set([...before, ...target].map(({ copy }) => copy.pageIndex));
    const changes = await Promise.all([...pages].map((pageIndex) => remakePage(pageIndex, target)));
    const back = target.filter((mark) => !before.includes(mark));
    const gone = before.filter((mark) => !target.includes(mark));
    // A mark that only goes is shown first.
    if (back.length === 0) [...marks].find(([, kept]) => kept === gone[0])?.[0].div.scrollIntoView({ block: "nearest" });
    for (const change of changes) change();
    at += by;
    report();
    const [first] = back.length > 0 ? back : gone;
    void show(new Set(back), first!.copy.pageIndex, hadKeyboard);
  }

  let going = Promise.resolve();
  const next = (by: 1 | -1) => (going = going.then(() => go(by), () => go(by)));
  const history = { undo: () => next(-1), redo: () => next(1), settle };
  histories.set(manager, history);
  return history;
}
