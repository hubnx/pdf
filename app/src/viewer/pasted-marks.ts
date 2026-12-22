// Marks on their way to the clipboard and from it, in pdf.js's own form. They go on a page together, whole, and beside the marks
// they were copied from. pdf.js itself moves each by its own size, cuts off ink that lies outside the page, as it can when
// it's from a larger one, and at a mark it can't read it stops, with the ink of those before it on the screen only.
import { AnnotationEditorType, AnnotationEditorUIManager, MathClamp } from "pdfjs-dist/legacy/build/pdf.mjs";
import { focusMarks, type MarkCopy, type MarkEditor, type MarkLayer } from "./mark-editors.ts";

type PageBox = MarkLayer["viewport"]["rawDims"];

const { FREETEXT, INK, SIGNATURE } = AnnotationEditorType;
/** Other PDF viewers copy marks in the same way, also highlights and pictures. */
const ownTypes = new Set([FREETEXT, INK, SIGNATURE]);

const { copy } = AnnotationEditorUIManager.prototype;
// pdf.js would take every copy, cut and paste in the window that it hears of, and it hears of none while the text cursor is in
// the page's words. So marks.ts listens in its place.
Object.assign(AnnotationEditorUIManager.prototype, { copy() {}, cut() {}, async paste() {} });
/** Puts the selected marks on the clipboard. */
export const copyMarks = (manager: AnnotationEditorUIManager, event: ClipboardEvent): void => copy.call(manager, event);

/** The marks on the clipboard that this app can show. Any website may have put something there. */
export function readCopies(clipboardData: DataTransfer | null): MarkCopy[] {
  try {
    return (JSON.parse(clipboardData!.getData("application/pdfjs")) as MarkCopy[])
      .filter(({ annotationType, rect }) => ownTypes.has(annotationType) && rect.length === 4 && rect.every(Number.isFinite))
      // Firefox copies a signature drawn in it as lines of a thickness, as ink is.
      .map((copy) => (copy.areContours === false ? { ...copy, annotationType: INK, opacity: 1 } : copy));
  } catch { return []; }
}

/** How far copies go to the side of what is there already, in points. */
const step = 12;
const middleOf = ([left, bottom, right, top]: readonly number[]) => [(left! + right!) / 2, (bottom! + top!) / 2];

/** `there` are the boxes of the marks that are on the page. */
export function placeCopies(copies: readonly MarkCopy[], { pageWidth, pageHeight, pageX, pageY }: PageBox, there: readonly (readonly number[])[]): MarkCopy[] {
  const sides = (side: number) => copies.map(({ rect }) => rect[side]!);
  const [left, bottom] = [Math.min(...sides(0)), Math.min(...sides(1))];
  const [width, height] = [Math.max(...sides(2)) - left, Math.max(...sides(3)) - bottom];
  const size = Math.min(1, pageWidth / width, pageHeight / height);
  const [lastX, lastY] = [pageX + pageWidth - width * size, pageY + pageHeight - height * size];
  const [startX, startY] = [MathClamp(left, pageX, lastX), MathClamp(bottom, pageY, lastY)];
  let [x, y] = [startX, startY];
  const place = (value: number, index: number) => (index % 2 === 0 ? x + (value - left) * size : y + (value - bottom) * size);

  // By their middles: other viewers leave some room round the ink in what they copy.
  const [taken, own] = [there.map(middleOf), copies.map(({ rect }) => middleOf(rect))];
  const isOnAnother = () => own.some((middle) => taken.some((other) => middle.map(place).every((at, side) => Math.abs(at - other[side]!) < step / 2)));
  // To the right and down, and when the page ends there, to the left and up.
  for (let steps = 1; steps < 100 && isOnAnother(); steps += 1) {
    const way = step * (steps < 50 ? steps : 50 - steps);
    [x, y] = [MathClamp(startX + way, pageX, lastX), MathClamp(startY - way, pageY, lastY)];
  }

  return copies.map(({ rect, thickness, fontSize, paths, ...copy }) => {
    // What isn't a number in a path is null on the clipboard.
    const move = (path: readonly (number | null)[]) => path.map((value, index) => (value === null ? null : place(value, index)));
    return {
      ...copy,
      rect: rect.map(place),
      ...(thickness !== undefined && { thickness: thickness * size }),
      ...(fontSize !== undefined && { fontSize: fontSize * size }),
      ...(paths && { paths: { lines: paths.lines.map(move), points: paths.points.map(move) } }),
    };
  });
}

/** pdf.js would move a pasted mark by the mark's size, and forgets the page's corner and the room round typed words. */
function keepPlace(mark: MarkEditor, { annotationType, rect }: MarkCopy, { pageWidth, pageHeight }: PageBox): void {
  if (annotationType === FREETEXT) {
    const [left, bottom] = mark.getPDFRect();
    mark.x += (rect[0]! - left!) / pageWidth;
    mark.y -= (rect[1]! - bottom!) / pageHeight;
  }
  mark._moveAfterPaste = (x, y) => { Object.assign(mark, { x, y }); };
}

/** Puts copies on a page, as one step to undo, and selects them. One that can't be read is left out. */
export async function pasteMarks({ manager, layer, copies }: { manager: AnnotationEditorUIManager; layer: MarkLayer; copies: readonly MarkCopy[] }): Promise<void> {
  const { viewport: { rawDims }, pageIndex } = layer;
  const there = [...(manager.getEditors(pageIndex) as Iterable<MarkEditor>)].map((mark) => mark.getPDFRect());
  const marks: MarkEditor[] = [];
  for (const copy of placeCopies(copies, rawDims, there)) {
    const mark = await layer.deserialize(copy).catch(() => null);
    if (!mark) continue;
    keepPlace(mark, copy, rawDims);
    marks.push(mark);
  }
  if (marks.length === 0) return;
  manager.addCommands({
    cmd() {
      for (const mark of marks) layer.addOrRebuild(mark);
      // Some select themselves as they come.
      marks.forEach((mark, index) => (index === 0 ? manager.setSelected(mark as never) : manager.toggleSelected(mark as never)));
      focusMarks(marks);
    },
    undo() { for (const mark of marks) mark.remove(); },
    mustExec: true,
  });
}
