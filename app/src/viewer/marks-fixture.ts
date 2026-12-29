// Two pages for the tests of marks, drawn by pdf.js's own editors in place of a browser.
import { AnnotationEditorLayer, AnnotationEditorUIManager, AnnotationLayer, DrawLayer, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { onTestFinished, vi } from "vitest";
import { createMarks, type Marks, type NewMark } from "./marks.ts";

/** Two empty pages of 200 by 400 points, whose corner isn't at zero. */
function twoPages(more = ""): Uint8Array {
  const page = `<< /Type /Page /Parent 2 0 R /MediaBox [10 20 210 420] /Resources << >> ${more} >>`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>", page, page];
  let pdf = "%PDF-1.7\n";
  const rows = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  return new TextEncoder().encode(`${pdf}xref\n0 5\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

export const tick: NewMark = { kind: "shape", shape: "tick", colour: "#cc0000" };
export const text: NewMark = { kind: "text", size: 12, colour: "#000000" };
const square = [new Float32Array([0, 0, 10, 0, 10, 10, 0, 10, 0, 0])];
export const signature: NewMark = { kind: "ink", ink: { edges: square, width: 10, height: 10 }, height: 20, colour: "#0000cc", description: "Signature" };

/** pdf.js moves the keyboard and puts its buttons beside a mark a moment later, with one timer that starts another. */
export async function settled(): Promise<void> {
  for (let round = 0; round < 4; round += 1) await new Promise((resolve) => { setTimeout(resolve); });
}

/** Answers whether the browser would go on with what the key does by itself. */
export function press(key: string, more: KeyboardEventInit = {}): boolean {
  return document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
}

/** Letters half as wide as high, as a browser's are about, and without a size on a page that isn't shown. */
export function measureLetters(): void {
  const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (!this.isConnected || this.closest("[hidden]")) return new DOMRect();
    const [, points] = /^calc\((\d+)px/.exec(this.querySelector<HTMLElement>(".internal")?.style.fontSize ?? "") ?? [];
    const scale = Number(this.closest<HTMLElement>(".annotationEditorLayer")?.style.getPropertyValue("--total-scale-factor"));
    return new DOMRect(0, 0, (this.textContent.length * Number(points) * scale) / 2, Number(points) * scale);
  });
  onTestFinished(() => measure.mockRestore());
}

// pdf.js reads the space round typed text from its style sheet, which isn't here.
document.documentElement.style.setProperty("--freetext-padding", "0px");

/** pdf.js's real editors and pages, with a stand-in for its viewer, which needs a browser that lays pages out. `whileOpening` runs before pdf.js has its editors. */
export async function openPages(more?: string, whileOpening?: (marks: Marks) => void) {
  const listeners = new AbortController();
  const task = getDocument({ data: twoPages(more), verbosity: 0 });
  onTestFinished(() => { listeners.abort(); return task.destroy(); });
  const pdf = await task.promise;
  const eventBus = new EventBus();
  const scroller = document.createElement("div");
  document.body.replaceChildren(scroller);
  // The window shows the lower left quarter of a page.
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 100, 200);
  let wanted = 0;
  let isOpen = false;
  const viewer = {
    pdfDocument: pdf,
    currentPageNumber: 1,
    /** What pdf.js still has to do before it changes its mode. */
    drawn: Promise.resolve(),
    /** The viewer, too, gives up a change of mode for the next one. */
    set annotationEditorMode({ mode }: { mode: number }) {
      if (!isOpen) throw new Error("The AnnotationEditor is not enabled.");
      wanted = mode;
      void this.drawn.then(async () => {
        if (mode !== wanted) return;
        await manager.updateMode(mode);
        if (mode === wanted) eventBus.dispatch("annotationeditormodechanged", { mode });
      });
    },
  };
  const [onChange, onEdited] = [vi.fn(), vi.fn()];
  const marks = createMarks({ viewer: viewer as never, eventBus, scroller, signal: listeners.signal, onChange, onEdited });
  const manager = new AnnotationEditorUIManager(scroller, scroller, null, null, null, null, eventBus, pdf, null, null, false, false, false, null, null, false, false);
  onTestFinished(() => manager.destroy());
  whileOpening?.(marks);
  isOpen = true;
  eventBus.dispatch("annotationeditoruimanager", { uiManager: manager });
  // Two of pdf.js's own pixels to a point.
  eventBus.dispatch("scalechanging", { scale: 1.5 });

  /** Draws a page as the viewer does each time it comes into view. Answers how to take it away again. */
  async function draw(pageNumber = 1) {
    const page = document.createElement("div");
    page.className = "page";
    page.dataset.pageNumber = String(pageNumber);
    const div = document.createElement("div");
    div.className = "annotationEditorLayer";
    page.append(div);
    scroller.append(page);
    const pdfPage = await pdf.getPage(pageNumber);
    const viewport = pdfPage.getViewport({ scale: 1, dontFlip: true });
    const annotationLayer = new AnnotationLayer({ div: document.createElement("div"), page: pdfPage, viewport, annotationEditorUIManager: manager } as never);
    await annotationLayer.render({ annotations: await pdfPage.getAnnotations() } as never);
    div.getBoundingClientRect = vi.fn(() => new DOMRect(0, -200, viewport.width, viewport.height));
    const drawLayer = new DrawLayer({ pageIndex: pageNumber - 1 });
    drawLayer.setParent(page);
    const layer = new AnnotationEditorLayer({ uiManager: manager, pageIndex: pageNumber - 1, div, viewport, annotationLayer, drawLayer, l10n: { get: async () => "" } } as never);
    layer.render({ viewport } as never);
    eventBus.dispatch("annotationeditorlayerrendered", { pageNumber });
    // The viewer, too, ends a page's layers before it takes their elements away.
    const remove = () => { layer.destroy(); page.remove(); };
    // Before its manager, as the viewer does when a PDF closes.
    onTestFinished(remove);
    return { page, div, remove };
  }
  const saved = () => [...manager.getEditors(0), ...manager.getEditors(1)].map((editor) => editor.serialize());
  const undoSteps = async () => { let steps = 0; while (marks.getState().canUndo) { await marks.undo(); steps += 1; } return steps; };
  return { marks, manager, pdf, viewer, eventBus, draw, saved, undoSteps, onChange, onEdited, close: () => listeners.abort() };
}

export const middleOf = ([left, bottom, right, top]: number[]) => [(left! + right!) / 2, (bottom! + top!) / 2].map(Math.round);
