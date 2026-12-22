// pdf.js's mark editors as this app uses them: the parts its own types leave loose, and what a reader would expect of them.
import { AnnotationEditorUIManager, AnnotationLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFPageView } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { parseHexColour } from "../theme/contrast.ts";

interface DrawingOptions { fill?: string; updateProperties(properties: Record<string, string>): void; toSVGProperties(): object }
/** What pdf.js puts on the clipboard for a mark, in points on its page. */
export interface MarkCopy {
  annotationType: number;
  pageIndex: number;
  /** Left, bottom, right and top. */
  rect: readonly number[];
  color: readonly number[];
  opacity?: number;
  thickness?: number;
  fontSize?: number;
  value?: string;
  /** Only signatures have it: whether their paths are the edges of the ink, as all of this app's are. */
  areContours?: boolean;
  /** Only drawn marks have it. */
  paths?: { lines: readonly (readonly (number | null)[])[]; points: readonly (readonly (number | null)[])[] };
}
export interface MarkEditor {
  div: HTMLElement;
  /** Null while the mark's page is off screen. */
  parent: { drawLayer: { updateProperties(id: number, properties: object): void } } | null;
  isAttachedToDOM: boolean;
  /** Shares of the page. */
  x: number;
  y: number;
  width: number;
  height: number;
  getPDFRect(): number[];
  /** Null for a text box without words. */
  serialize(isForCopying: true): MarkCopy | null;
  setParent(parent: null): void;
  /** Only drawn marks have it. */
  onScaleChanging?(): void;
  remove(): void;
  _moveAfterPaste(x: number, y: number): void;
  _drawId: number;
  _drawingOptions: DrawingOptions;
}
export interface MarkLayer {
  pageIndex: number;
  div: HTMLElement;
  /** Pixels on the screen per point on the page. It leaves out a page's own unit of length, which few pages set. */
  scale: number;
  viewport: { rotation: number; rawDims: { pageWidth: number; pageHeight: number; pageX: number; pageY: number } };
  createAndAddNewEditor(at: { offsetX: number; offsetY: number }, isCentered: boolean, data?: object): MarkEditor;
  deserialize(data: object): Promise<MarkEditor | null>;
  addOrRebuild(editor: MarkEditor): void;
}
export interface MarkType {
  _type: string;
  _INNER_MARGIN?: number;
  _defaultDrawingOptions: { _viewParameters: AnnotationEditorUIManager["viewParameters"] };
  prototype: {
    _drawingOptions: DrawingOptions;
    createDrawingOptions(data: { color?: readonly number[] }): void;
    render(): HTMLElement;
    serialize(isForCopying?: boolean): { color: number[] } | null;
  };
}

export const toRgb = (hex: string) => { const { red, green, blue } = parseHexColour(hex); return [red, green, blue]; };
const toHex = (rgb: readonly number[]) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;

export const isOnMark = (target: EventTarget | null) => target instanceof Element && target.closest(".annotationEditorLayer > div") !== null;

/** pdf.js saves and copies every signature in black. Its other marks keep their colour; this makes signatures do so. */
function keepSignatureColours(signature: MarkType["prototype"]): void {
  const { createDrawingOptions, serialize } = signature;
  Object.assign(signature, {
    createDrawingOptions(this: MarkType["prototype"], data: { color?: readonly number[] }) {
      createDrawingOptions.call(this, data);
      if (data.color) this._drawingOptions.updateProperties({ fill: toHex(data.color) });
    },
    serialize(this: MarkType["prototype"], isForCopying?: boolean) {
      const data = serialize.call(this, isForCopying);
      const { fill } = this._drawingOptions;
      return data && fill?.startsWith("#") ? { ...data, color: toRgb(fill) } : data;
    },
  });
}

/** A text box. The page's size is in pixels, as pdf.js counts them. */
interface TextBox {
  readonly parentDimensions: readonly [width: number, height: number];
  readonly parentScale: number;
  readonly parentRotation: number;
}

/**
 * pdf.js measures typed words where they stand. While it draws their page again or has taken it away they have no size
 * there, and the saved copy would lose them; on a page with its own unit of length they have too large a one. This
 * measures a copy of the box, at the scale pdf.js counts with.
 */
function measureWords(box: MarkType["prototype"]): void {
  const { render } = box;
  Object.assign(box, {
    render(this: TextBox) {
      const div = render.call(this);
      div.getBoundingClientRect = () => {
        const [pageWidth, pageHeight] = this.parentDimensions;
        const layer = document.createElement("div");
        layer.className = "annotationEditorLayer";
        layer.dataset.mainRotation = String(this.parentRotation);
        layer.style.width = `${pageWidth}px`;
        layer.style.height = `${pageHeight}px`;
        layer.style.setProperty("--total-scale-factor", String(this.parentScale));
        layer.append(div.cloneNode(true));
        document.body.append(layer);
        const { width, height } = layer.firstElementChild!.getBoundingClientRect();
        layer.remove();
        const { x, y } = HTMLElement.prototype.getBoundingClientRect.call(div);
        return new DOMRect(x, y, width, height);
      };
      return div;
    },
  });
}

// What is in a PDF when it's opened stays as it is. pdf.js would let a click move or delete somebody else's signature
// there, and draws its pages without such marks from the first tool on.
AnnotationLayer.prototype.getEditableAnnotations = () => [].values();
AnnotationLayer.prototype.hasEditableAnnotations = () => false;
PDFPageView.prototype.toggleEditingMode = () => {};

/**
 * pdf.js hands the keyboard of a mark that is unselected to the page on screen. While that page has still to be drawn it
 * would stop halfway, for example with a deleted mark that is gone from the screen and stays in the saved copy.
 */
function unselectAnywhere(mark: { unselect(): void }): void {
  const { unselect } = mark;
  mark.unselect = function (this: { div: HTMLElement | null; _uiManager: AnnotationEditorUIManager; unselect(): void }) {
    const { activeElement } = document;
    if (!this._uiManager.currentLayer && activeElement instanceof HTMLElement && this.div?.contains(activeElement)) activeElement.blur();
    unselect.call(this);
  };
}

// Space on a mark would open a text box of pdf.js's own look, but here text has its button. A picture dropped on a page would
// become a mark that this app doesn't make. Marks are pasted by pasted-marks.ts.
Object.assign(AnnotationEditorUIManager.prototype, { addNewEditorFromKeyboard() {}, dragOver() {}, drop() {}, async paste() {} });

const changed = new WeakSet<MarkType>();
/** pdf.js has one set of types for all PDFs a window opens. */
function changeType(type: MarkType): void {
  if (changed.has(type)) return;
  changed.add(type);
  if (type._type === "signature") keepSignatureColours(type.prototype);
  if (type._type === "freetext") {
    measureWords(type.prototype);
    unselectAnywhere(Object.getPrototypeOf(type.prototype));
  }
  // pdf.js leaves three pixels round the ink, which are more points the smaller the zoom. A mark at the page's edge would
  // be pushed inward by each zoom out.
  if (type._type === "ink" || type._type === "signature") type._INNER_MARGIN = 0;
}

/** Call it before the first page is drawn. pdf.js opens a text box where the person clicks; `onTextClick` does it instead. */
export function adaptEditors(manager: AnnotationEditorUIManager, { onTextClick }: { onTextClick: (layer: MarkLayer, event: MouseEvent) => void }): void {
  const { registerEditorTypes, addLayer, copy, cut } = manager;
  manager.registerEditorTypes = (types: readonly MarkType[]) => {
    for (const type of types) {
      changeType(type);
      // Its lines would keep the zoom of the first PDF this window opened.
      if (type._type === "ink") type._defaultDrawingOptions._viewParameters = manager.viewParameters;
    }
    registerEditorTypes.call(manager, types);
  };

  manager.addLayer = (layer) => {
    const { createAndAddNewEditor, destroy } = layer;
    layer.createAndAddNewEditor = (at, isCentered, data) => {
      if (!(at instanceof MouseEvent)) return createAndAddNewEditor.call(layer, at, isCentered, data);
      // pdf.js also takes a touch that turns into scrolling for a click.
      if (at.type !== "pointercancel") onTextClick(layer as unknown as MarkLayer, at);
      return undefined as never;
    };
    // A mark stays on its page. On another one it would keep the size, corner and turn of the page it was made on.
    layer.findNewParent = () => false;
    // pdf.js moves and sizes a selected mark whose page is gone only halfway, so such a mark is selected no longer.
    layer.destroy = () => {
      // The end of the typing in a box selects it again.
      if ((manager.getActive() as MarkEditor | null)?.parent === layer) manager.commitOrRemove();
      for (const mark of manager.getEditors(layer.pageIndex)) manager.unselect(mark);
      destroy.call(layer);
    };
    addLayer.call(manager, layer);
  };

  // It takes every copy and cut in the window, and stops the browser's own. Only what's about marks is for it.
  const onMark = (take: (event: ClipboardEvent) => void) => (event: ClipboardEvent) => {
    if (!isOnMark(event.target)) return;
    // While a mark is sized by keys one of its handles has the keyboard. Only when that ends does its ink follow its box.
    (event.target as Element).closest<HTMLElement>(".annotationEditorLayer > div")!.focus();
    take.call(manager, event);
  };
  manager.copy = onMark(copy);
  manager.cut = onMark(cut);
}
