// Ink made in the browser: drawn, put on a hidden canvas, then traced.
import { strokeDabs, type PenPoint } from "./pen.ts";
import { traceInk, type Ink } from "./trace.ts";

/** The longest side of the canvas that is traced: twice as fine as a signature 180 points wide prints at 300 dpi. */
const longestSide = 1600;
/** Small drawings are traced this much larger at most. */
const largestScale = 4;

function onCanvas({ width, height, draw }: { width: number; height: number; draw: (context: OffscreenCanvasRenderingContext2D) => void }): ImageData {
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  draw(context);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** What was drawn on a clear canvas covers each pixel as far as the pixel is solid. */
function traceDrawing(options: Parameters<typeof onCanvas>[0]): Ink | null {
  const { data, width, height } = onCanvas(options);
  const coverage = new Uint8Array(width * height);
  for (let pixel = 0; pixel < coverage.length; pixel++) coverage[pixel] = data[pixel * 4 + 3]!;
  return traceInk({ coverage, width, height });
}

export function drawStrokes({ context, strokes }: { context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D; strokes: readonly (readonly PenPoint[])[] }): void {
  for (const points of strokes) {
    context.beginPath();
    for (const { x, y, radius } of strokeDabs(points)) { context.moveTo(x + radius, y); context.arc(x, y, radius, 0, 2 * Math.PI); }
    context.fill();
  }
}

export function inkFromStrokes(strokes: readonly (readonly PenPoint[])[]): Ink | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of strokes.flat()) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  if (left > right) return null;
  const margin = 6;
  const [width, height] = [right - left + 2 * margin, bottom - top + 2 * margin];
  const scale = Math.min(largestScale, longestSide / Math.max(width, height));
  return traceDrawing({
    width: width * scale, height: height * scale,
    draw(context) { context.scale(scale, scale); context.translate(margin - left, margin - top); drawStrokes({ context, strokes }); },
  });
}
