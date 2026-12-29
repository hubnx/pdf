// What a person adds to the pages: ink, shapes and text, through pdf.js's own mark editors (mark-editors.ts).
import { AnnotationEditorParamsType, AnnotationEditorType, type AnnotationEditorUIManager } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { EventBus, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { takesWords } from "../keys/takes-words.ts";
import "./marks.css";
import type { Ink } from "../signature/trace.ts";
import { adaptEditors, isForMarks, isOnMark, toRgb, type MarkCopy, type MarkEditor, type MarkLayer } from "./mark-editors.ts";
import { keepHistory, type MarkHistory } from "./mark-history.ts";
import { copyMarks, pasteMarks, readCopies } from "./pasted-marks.ts";
import { placeShape, type ShapeName } from "./shapes.ts";

/** Colours are hex, sizes are points on the page. The description goes into the PDF, for screen readers. */
export type NewMark =
  | { kind: "ink"; ink: Ink; height: number; colour: string; description: string }
  | { kind: "shape"; shape: ShapeName; colour: string }
  /** `words` are typed for the person, as a date is. */
  | { kind: "text"; size: number; colour: string; words?: string };

export interface MarksState { tool: NewMark | null; canUndo: boolean; canRedo: boolean }

export interface Marks {
  getState(): MarksState;
  /** Each click on a page then adds this mark there, until another tool, Escape or null. */
  setTool(tool: NewMark | null): Promise<void>;
  /** The keyboard's way: adds the mark in the middle of what's on screen of the page, ready for the arrow keys. Text to type stays the tool. */
  addInView(mark: NewMark): Promise<void>;
  /** Changes the marks selected on the pages, if any, as one step to undo. */
  restyleSelected(style: { colour?: string; textSize?: number }): void;
  undo(): Promise<void>;
  redo(): Promise<void>;
  /**
   * Ends what the person is doing to a mark by keys, as leaving it does: typing, sizing or moving it. A copy of the PDF has
   * all of it only then, and pdf.js tells of a move only a second after the last key.
   */
  finishEditing(): void;
}

/** A place on the screen, as a pointer event gives it. */
interface ScreenPlace { clientX: number; clientY: number }

/** A place on a page as its file stores it, which the reader may see turned: shares of its width and height, from the top left. */
interface PagePlace { x: number; y: number }
function placeOn({ div, viewport }: MarkLayer, { clientX, clientY }: ScreenPlace): PagePlace {
  const page = div.getBoundingClientRect();
  const [across, down] = [(clientX - page.left) / page.width, (clientY - page.top) / page.height];
  const [x, y] = ({ 0: [across, down], 90: [down, 1 - across], 180: [1 - across, 1 - down], 270: [1 - down, across] } as const)[viewport.rotation as 0 | 90 | 180 | 270];
  return { x, y };
}

export function createMarks({ viewer, eventBus, scroller, signal, onChange, onEdited }: {
  viewer: PDFViewer;
  eventBus: EventBus;
  /** The element the pages scroll in. */
  scroller: HTMLElement;
  /** Aborted when the document closes. */
  signal: AbortSignal;
  onChange: (state: MarksState) => void;
  /** Called after a mark was added, changed or removed. */
  onEdited: () => void;
}): Marks {
  let manager: AnnotationEditorUIManager | undefined;
  let history: MarkHistory | undefined;
  let state: MarksState = { tool: null, canUndo: false, canRedo: false };
  const update = (changes: Partial<MarksState>) => { state = { ...state, ...changes }; onChange(state); };

  eventBus.on("annotationeditoruimanager", ({ uiManager }: { uiManager: AnnotationEditorUIManager }) => {
    manager = uiManager;
    adaptEditors(uiManager, { onTextClick: (layer, event) => { if (state.tool?.kind === "text") void placeTool(layer, event); } });
    history = keepHistory({ manager: uiManager, viewer, scroller, signal, layerOnScreen, onChange: (steps) => { update(steps); onEdited(); } });
    // The person can have chosen a tool while the PDF was still opening.
    if (mode !== AnnotationEditorType.NONE) viewer.annotationEditorMode = { mode };
  }, { signal });

  // The mode pdf.js is in or on its way to. It takes a moment to change.
  let mode: number = AnnotationEditorType.NONE;
  let changed: Promise<unknown> = Promise.resolve();
  /** pdf.js adds only the kind of mark its mode names. Signature is the mode in which clicks on a page add nothing. */
  function setMode(wanted: number): Promise<unknown> {
    if (mode === wanted) return changed;
    mode = wanted;
    changed = new Promise((resolve) => eventBus.on("annotationeditormodechanged", resolve, { once: true, signal }));
    if (manager) viewer.annotationEditorMode = { mode };
    return changed;
  }

  /** Adds the mark round a place on a page. Text starts where the person clicked; without words it gets an empty box to type in. */
  async function add({ mark, layer, place: { x, y }, isClick }: { mark: NewMark; layer: MarkLayer; place: PagePlace; isClick: boolean }): Promise<void> {
    const { viewport: { rotation, rawDims: { pageWidth, pageHeight, pageX, pageY } }, scale } = layer;
    const point = { offsetX: x * pageWidth * scale, offsetY: y * pageHeight * scale };
    if (mark.kind === "text") {
      const box = layer.createAndAddNewEditor(point, !isClick, { color: mark.colour, fontSize: mark.size });
      if (!mark.words) return;
      box.editorDiv!.textContent = mark.words;
      box.commit();
      if (isClick) return;
      // There is nothing left to type, so the tool is put away. That unselects every mark.
      await setTool(null);
      select(box);
      return;
    }
    if (mark.kind === "ink") {
      const { ink: { edges, width, height }, description } = mark;
      const [pageAcross, pageDown] = rotation % 180 === 0 ? [pageWidth, pageHeight] : [pageHeight, pageWidth];
      const size = Math.min(mark.height / height, (0.9 * pageAcross) / width, (0.9 * pageDown) / height);
      // Given in points and in the middle of the page, the ink stays as it is. pdf.js would make any other as large as the
      // page first, lose its room at the edge, and squeeze a low signature.
      const [left, top] = [(pageAcross - width * size) / 2, (pageDown - height * size) / 2];
      const curves = edges.map((points) => ({ points: points.map((place, index) => place * size + (index % 2 === 0 ? left : top)) }));
      const lines = { curves, width: pageAcross, height: pageDown };
      const editor = layer.createAndAddNewEditor(point, true, { signatureData: { lines, mustSmooth: false, areContours: true, description, uuid: null, heightInPage: height * size } });
      editor._drawingOptions.updateProperties({ fill: mark.colour });
      editor.parent!.drawLayer.updateProperties(editor._drawId, editor._drawingOptions.toSVGProperties());
      return;
    }
    const page = [pageX, pageY, pageX + pageWidth, pageY + pageHeight] as const;
    const { points, thickness, rect } = placeShape({ shape: mark.shape, x: pageX + x * pageWidth, y: pageY + (1 - y) * pageHeight, rotation, page });
    const editor = await layer.deserialize({ annotationType: AnnotationEditorType.INK, color: toRgb(mark.colour), thickness, opacity: 1, rect, rotation, paths: { points } });
    if (!editor || signal.aborted) return;
    layer.addOrRebuild(editor);
    select(editor);
  }

  /** Ready for the arrow keys. */
  function select(mark: MarkEditor): void {
    manager?.setSelected(mark as unknown as Parameters<AnnotationEditorUIManager["setSelected"]>[0]);
    mark.div.focus();
  }

  // A mark on its way to a page is given up when the person chooses again or presses Escape.
  let choices = 0;
  async function setTool(tool: NewMark | null): Promise<void> {
    choices += 1;
    update({ tool });
    scroller.classList.toggle("placing-mark", tool !== null);
    if (tool?.kind === "text") await setMode(AnnotationEditorType.FREETEXT);
    else if (tool || mode === AnnotationEditorType.FREETEXT) await setMode(AnnotationEditorType.SIGNATURE);
  }

  /** Puts the tool where the person clicked, once pdf.js is in the mode for it. */
  async function placeTool(clicked: MarkLayer, event: MouseEvent): Promise<void> {
    const { tool } = state;
    if (!tool) return;
    const place = placeOn(clicked, event);
    // Ticks go on one after another; a signature goes on once.
    if (tool.kind === "ink") void setTool(null);
    const choice = choices;
    await changed;
    const layer: MarkLayer | undefined = manager?.getLayer(clicked.pageIndex);
    if (layer && choice === choices) await add({ mark: tool, layer, place, isClick: true });
  }

  /** The mark layer of the page on screen. After a jump or a zoom pdf.js still draws that page, so this waits, unless the reader moves on. */
  async function layerOnScreen(): Promise<MarkLayer | undefined> {
    const page = viewer.currentPageNumber;
    while (viewer.currentPageNumber === page) {
      const layer: MarkLayer | undefined = manager?.getLayer(page - 1);
      if (layer && !layer.div.hidden) return layer;
      await new Promise((resolve) => eventBus.on("annotationeditorlayerrendered", resolve, { once: true, signal }));
    }
    return undefined;
  }

  /** Puts marks from the clipboard on the page on screen. A PDF that has just been opened isn't in a mode for marks yet. */
  async function paste(copies: readonly MarkCopy[]): Promise<void> {
    const choice = choices;
    if (mode === AnnotationEditorType.NONE) await setMode(AnnotationEditorType.SIGNATURE);
    const layer = await layerOnScreen();
    if (manager && layer && choice === choices) await pasteMarks({ manager, layer, copies });
  }

  /** The middle of what the window shows of a page. */
  function middleOf({ div }: MarkLayer): ScreenPlace {
    const page = div.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return {
      clientX: (Math.max(page.left, view.left) + Math.min(page.right, view.right)) / 2,
      clientY: (Math.max(page.top, view.top) + Math.min(page.bottom, view.bottom)) / 2,
    };
  }

  // A mark that is dragged and let go beside itself gives its page a click, which isn't one for the tool.
  let isFromMark = false;
  scroller.addEventListener("pointerdown", ({ target }) => { isFromMark = isOnMark(target); }, { capture: true, signal });
  scroller.addEventListener("click", (event) => {
    // A click on a mark selects it.
    if (isFromMark || !(event.target instanceof HTMLElement) || !event.target.classList.contains("annotationEditorLayer")) return;
    // In text mode pdf.js says where a box opens. It opens none for the click that ends the typing in another.
    if (state.tool?.kind === "text" && manager?.getMode() === AnnotationEditorType.FREETEXT) return;
    const layer: MarkLayer | undefined = manager?.getLayer(Number(event.target.closest<HTMLElement>(".page")?.dataset.pageNumber) - 1);
    if (layer) void placeTool(layer, event);
  }, { signal });
  scroller.ownerDocument.addEventListener("keydown", (event) => { if (event.key === "Escape") void setTool(null); }, { capture: true, signal });
  // pdf.js listens for its keys on the window. Only a mark's own keys go there, and Escape, which ends whatever pdf.js is
  // doing. In a dialog Escape is the dialog's.
  scroller.ownerDocument.addEventListener("keydown", (event) => {
    const isInDialog = event.target instanceof Element && event.target.closest("dialog") !== null;
    if (isInDialog || (event.key !== "Escape" && !isForMarks(manager, event.target))) event.stopPropagation();
  }, { signal });
  // A browser sends a copy, a cut or a paste to where the text cursor was last, which can be another mark or the page's
  // words. What has the keyboard says what it's about.
  const { ownerDocument } = scroller;
  for (const name of ["copy", "cut"] as const) {
    ownerDocument.addEventListener(name, (event) => {
      const { activeElement } = ownerDocument;
      if (!manager || !isForMarks(manager, activeElement) || takesWords(activeElement)) return;
      // pdf.js's page would put the selected words of its own on the clipboard.
      event.stopPropagation();
      // While a mark is sized by keys one of its handles has the keyboard. Only when that ends does its ink follow its box.
      activeElement!.closest<HTMLElement>(".annotationEditorLayer > div")?.focus();
      copyMarks(manager, event);
      if (name === "cut") manager.delete();
    }, { capture: true, signal });
  }
  ownerDocument.addEventListener("paste", ({ clipboardData }) => {
    const isForWords = takesWords(ownerDocument.activeElement) || ownerDocument.querySelector("dialog[open]") !== null;
    const copies = isForWords ? [] : readCopies(clipboardData);
    if (copies.length > 0) void paste(copies);
  }, { signal });
  scroller.addEventListener("focusin", (event) => {
    if (event.target instanceof Element && event.target.closest(".annotationLayer")) manager?.unselectAll();
  }, { signal });

  return {
    getState: () => state,
    setTool,
    async addInView(mark) {
      const chosen = setTool(mark.kind === "text" ? mark : null);
      const choice = choices;
      await chosen;
      // pdf.js is in the mode for the newer choice now, and must stay in it.
      if (choice !== choices) return;
      if (mark.kind !== "text") await setMode(AnnotationEditorType.SIGNATURE);
      const layer = await layerOnScreen();
      if (layer && choice === choices) await add({ mark, layer, place: placeOn(layer, middleOf(layer)), isClick: false });
    },
    restyleSelected({ colour, textSize }) {
      const { FREETEXT_COLOR, FREETEXT_SIZE, INK_COLOR } = AnnotationEditorParamsType;
      // With nothing selected pdf.js would take it for the look of every later mark.
      if (!manager?.hasSelection) return;
      for (const [type, value] of [[FREETEXT_COLOR, colour], [INK_COLOR, colour], [FREETEXT_SIZE, textSize]] as const) if (value !== undefined) manager.updateParams(type, value);
    },
    undo: async () => history?.undo(),
    redo: async () => history?.redo(),
    finishEditing() {
      manager?.commitOrRemove();
      history?.settle();
    },
  };
}
