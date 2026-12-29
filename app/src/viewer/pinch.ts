import { AnnotationEditorType, TouchManager, type AnnotationEditorUIManager } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { isOnMark } from "./mark-editors.ts";
import { stepZoom } from "./zoom.ts";

const smallest = stepZoom({ currentScale: 0, direction: "in" });
const largest = stepZoom({ currentScale: Infinity, direction: "out" });

// A centered page loses its margins as it grows. Browsers clamp pdf.js's intermediate scroll
// to zero, so keep the point from first contact even while the page is too narrow to scroll.
function anchorAt(viewer: PDFViewer, x: number, y: number) {
  const { container } = viewer;
  const page: HTMLElement | undefined = container.ownerDocument.elementFromPoint(x, y)?.closest(".page")
    ?? viewer.getPageView(viewer.currentPageNumber - 1)?.div;
  if (!page) return;
  const { left, top } = container.getBoundingClientRect();
  const across = (x - left + container.scrollLeft - page.offsetLeft - page.clientLeft) / viewer.currentScale;
  const down = (y - top + container.scrollTop - page.offsetTop - page.clientTop) / viewer.currentScale;
  return (midX: number, midY: number) => {
    container.scrollLeft = page.offsetLeft + page.clientLeft + across * viewer.currentScale - (midX - left);
    container.scrollTop = page.offsetTop + page.clientTop + down * viewer.currentScale - (midY - top);
  };
}

function cancelEdit(manager: AnnotationEditorUIManager, target: Element, pointerId: number): void {
  // Mark history releases a drag or handle on cancel. Ink needs a release to finish just the current stroke.
  const drawing = manager.getMode() === AnnotationEditorType.INK && !isOnMark(target);
  const release = new PointerEvent(drawing ? "pointerup" : "pointercancel", { bubbles: true, pointerType: "touch", pointerId });
  // pdf.js supplies the original state in the release command. Restore it before it reaches mark history.
  const { addCommands, endDragSession } = manager;
  manager.addCommands = ({ undo }: { undo(): void }) => undo();
  // A false drag result would select the pressed mark.
  manager.endDragSession = () => { endDragSession.call(manager); return true; };
  try {
    target.dispatchEvent(release);
  } finally {
    Object.assign(manager, { addCommands, endDragSession });
  }
  if (drawing) {
    const page = target.closest<HTMLElement>(".page");
    manager.getLayer(Number(page?.dataset.pageNumber) - 1)?.endDrawingSession();
  }
}

export function pinchPages({ viewer, signal, onPinchEnd }: {
  viewer: PDFViewer;
  signal: AbortSignal;
  /** pdf.js drops a zoom's name without reporting a scale change if the pinch rounds to the same percent. */
  onPinchEnd: () => void;
}): void {
  const { container } = viewer;

  let wasPinch = false;
  let manager: AnnotationEditorUIManager | undefined;
  viewer.eventBus.on("annotationeditoruimanager", ({ uiManager }: { uiManager: AnnotationEditorUIManager }) => {
    manager = uiManager;
  }, { signal });

  // The first finger reaches the editors before pdf.js knows it's a pinch. Keep its press to cancel like a scroll.
  let press: PointerEvent | undefined;
  const { defaultView } = container.ownerDocument;
  const capture = { capture: true, signal };
  defaultView!.addEventListener("pointerdown", (event) => {
    if (!(event.target instanceof Element) || !container.contains(event.target)) return;
    if (event.pointerType === "touch" && !event.isPrimary) {
      // The second press would replace the first in mark-history's window listener before we can cancel it.
      if (press && isOnMark(press.target)) event.stopImmediatePropagation();
      return;
    }
    wasPinch = false;
    press = event.pointerType === "touch" && event.target.closest(".annotationEditorLayer") ? event : undefined;
  }, capture);
  for (const type of ["pointerup", "pointercancel"] as const) {
    defaultView!.addEventListener(type, (event) => { if (event.pointerId === press?.pointerId) press = undefined; }, capture);
  }
  // The two fingers may come up in either order. A click can arrive even after the pinch has ended.
  container.addEventListener("click", (event) => {
    if (wasPinch && event.target instanceof Element && event.target.classList.contains("annotationEditorLayer")) event.stopPropagation();
  }, capture);

  // TouchManager waits for a second movement to confirm a pinch. Its first callback omits the first stretch.
  let initialDistance = 0;
  let follow: ReturnType<typeof anchorAt>;
  container.addEventListener("touchstart", ({ touches }) => {
    const [first, second] = touches;
    if (!first || !second || touches.length !== 2) return;
    initialDistance = Math.hypot(second.screenX - first.screenX, second.screenY - first.screenY);
    follow = anchorAt(viewer, (first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2);
  }, { signal, passive: true });
  let scale = 1;
  new TouchManager({
    container, signal,
    onPinchEnd() {
      // Finish the pending redraw before the next tap. A later redraw closes an empty text box.
      if (wasPinch) viewer.refresh();
      onPinchEnd();
    },
    onPinchStart() {
      scale = viewer.currentScale;
      wasPinch = true;
      if (!manager || !(press?.target instanceof Element)) return;
      cancelEdit(manager, press.target, press.pointerId);
    },
    onPinching([x, y]: [number, number], previous: number, distance: number, dx: number, dy: number) {
      // Carry the unrounded scale through the gesture. pdf.js rounds each update to a whole percent.
      scale = Math.max(smallest, Math.min(largest, scale * distance / (initialDistance || previous)));
      initialDistance = 0;
      viewer.updateScale({ drawingDelay: 400, scaleFactor: scale / viewer.currentScale });
      follow?.(x + dx, y + dy);
      viewer.update();
    },
    onPanning(dx: number, dy: number) {
      viewer.panBy(dx, dy);
      // Otherwise the next zoom reads the old scroll offsets against the newly scaled pages.
      viewer.update();
    },
  });
}
