// pdf.js's mark editors as this app uses them: the parts its own types leave loose, and what a reader would expect of them.
import { AnnotationEditorUIManager, AnnotationLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFPageView } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { takesWords } from "../keys/takes-words.ts";
import { parseHexColour } from "../theme/contrast.ts";

interface DrawingOptions { fill?: string; updateProperties(properties: Record<string, string>): void; toSVGProperties(): object }
export interface MarkEditor {
  div: HTMLElement;
  parent: { drawLayer: { updateProperties(id: number, properties: object): void } };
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
  if (Object.hasOwn(signature, "keepsColour")) return;
  const { createDrawingOptions, serialize } = signature;
  Object.assign(signature, {
    keepsColour: true,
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
  if (Object.hasOwn(box, "measuresCopy")) return;
  const { render } = box;
  Object.assign(box, {
    measuresCopy: true,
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

// Each of these gives the keyboard to the page on screen on its way. While that page has still to be drawn it would stop
// halfway, with a mark that is gone from the screen and stays in the saved copy. The keys of a mark call these, too.
const { prototype } = AnnotationEditorUIManager;
for (const change of ["undo", "redo", "delete"] as const) {
  const make = prototype[change];
  prototype[change] = function (this: AnnotationEditorUIManager) { if (this.currentLayer) make.call(this); };
}

/** Call it before the first page is drawn. pdf.js opens a text box where the person clicks; `onTextClick` does it instead. */
export function adaptEditors(manager: AnnotationEditorUIManager, { onTextClick }: { onTextClick: (layer: MarkLayer, event: MouseEvent) => void }): void {
  const { registerEditorTypes, addLayer, addCommands, copy, cut, paste } = manager;
  manager.registerEditorTypes = (types: readonly MarkType[]) => {
    for (const type of types) {
      if (type._type === "signature") keepSignatureColours(type.prototype);
      if (type._type === "freetext") measureWords(type.prototype);
      // Its lines would keep the zoom of the first PDF this window opened.
      if (type._type === "ink") type._defaultDrawingOptions._viewParameters = manager.viewParameters;
    }
    registerEditorTypes.call(manager, types);
  };

  // pdf.js writes a drawn mark into the steps to undo each time its page comes back on screen. Once is right.
  const written = new WeakSet<object>();
  manager.addLayer = (layer) => {
    const { addUndoableEditor, createAndAddNewEditor } = layer;
    layer.createAndAddNewEditor = (at, isCentered, data) => {
      if (!(at instanceof MouseEvent)) return createAndAddNewEditor.call(layer, at, isCentered, data);
      // pdf.js also takes a touch that turns into scrolling for a click.
      if (at.type !== "pointercancel") onTextClick(layer as unknown as MarkLayer, at);
      return undefined as never;
    };
    layer.addUndoableEditor = (editor) => {
      if (written.has(editor)) return;
      written.add(editor);
      addUndoableEditor.call(layer, editor);
    };
    addLayer.call(manager, layer);
  };
  // It also writes a drawn mark that is pasted twice, once as part of the paste.
  let isWriting = false;
  manager.addCommands = (step: object) => {
    if (isWriting) return;
    isWriting = true;
    try { addCommands.call(manager, step); } finally { isWriting = false; }
  };

  // It takes every copy, cut and paste in the window, and stops the browser's own. Only what's about marks is for it.
  manager.copy = (event: ClipboardEvent) => { if (isOnMark(event.target)) copy.call(manager, event); };
  manager.cut = (event: ClipboardEvent) => { if (isOnMark(event.target)) cut.call(manager, event); };
  manager.paste = async (event: ClipboardEvent) => {
    if (takesWords(event.target) || !event.clipboardData?.types.includes("application/pdfjs")) return;
    await paste.call(manager, event);
    (manager.firstSelectedEditor as MarkEditor | undefined)?.div.focus();
  };
}
