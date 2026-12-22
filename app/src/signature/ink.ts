// Ink made in the browser: drawn or typed, put on a hidden canvas, then traced.
import { strokeDabs, type PenPoint } from "./pen.ts";
import { longestInkSide, traceInk, type Ink } from "./trace.ts";

/** The longest side of the canvas that is traced: twice as fine as a signature 180 points wide prints at 300 dpi. */
const longestSide = 1600;
/** Small drawings are traced this much larger at most. */
const largestScale = 4;
/** How large a typed name's letters are on the canvas, in pixels. */
const letterSize = 240;
/** About half of what an iPhone's canvas holds. A longer name gets smaller letters. */
const largestTextCanvas = 8_000_000;
/** Under this size the fonts' thinnest strokes break. Only many letters joined without a space get there, as in Arabic. */
const smallestLetterSize = 160;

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

/** Answers null for a name with nothing to draw. */
export function inkFromText({ text, fontFamily, direction }: { text: string; fontFamily: string; direction: "ltr" | "rtl" }): Ink | null {
  // The direction puts a Latin initial on the right side of a Hebrew or an Arabic name.
  const write = (context: OffscreenCanvasRenderingContext2D, size: number) => Object.assign(context, { font: `${size}px ${fontFamily}`, direction, textAlign: "left" });
  const box = write(new OffscreenCanvas(1, 1).getContext("2d")!, letterSize).measureText(text);
  // Handwriting swings outside the space its letters take.
  const margin = letterSize / 2;
  const [left, right] = [Math.max(0, box.actualBoundingBoxLeft) + margin, Math.max(box.width, box.actualBoundingBoxRight) + margin];
  const [above, below] = [box.actualBoundingBoxAscent + margin, box.actualBoundingBoxDescent + margin];
  const [width, height] = [left + right, above + below];
  const scale = Math.min(1, Math.sqrt(largestTextCanvas / (width * height)), longestInkSide / Math.max(width, height));
  return traceDrawing({
    width: width * scale, height: height * scale,
    draw(context) {
      write(context, letterSize * scale).fillText(text, left * scale, above * scale);
      if (letterSize * scale >= smallestLetterSize) return;
      // An outline makes every stroke a pixel wider.
      context.lineJoin = "round";
      context.strokeText(text, left * scale, above * scale);
    },
  });
}
