import { parseHexColour } from "../theme/contrast.ts";

export type SignatureInkColour = "black" | "blue" | "red";

export const signatureInkHex: Record<SignatureInkColour, string> = {
  black: "#111111",
  blue: "#124191",
  red: "#a61c1c",
};

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number | null;
  timestampMilliseconds: number;
}

export interface DrawnStroke {
  points: readonly StrokePoint[];
  inkColour: SignatureInkColour;
  baseWidthPixels: number;
}

export class EmptySignatureError extends Error {
  constructor() {
    super("Draw or type a signature first.");
    this.name = "EmptySignatureError";
  }
}

export function computeStrokeWidth({ baseWidthPixels, pressure }: {
  baseWidthPixels: number;
  pressure: number | null;
}): number {
  if (pressure === null || pressure === 0) return baseWidthPixels;
  const clamped = Math.max(0, Math.min(1, pressure));
  return baseWidthPixels * (0.4 + 1.2 * clamped);
}

interface BrushPoint {
  x: number;
  y: number;
  radius: number;
}

interface Raster {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

function distanceToEdge(start: BrushPoint, end: BrushPoint) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const lengthSquared = deltaX ** 2 + deltaY ** 2;
  const radiusChange = end.radius - start.radius;

  // For a tap or a steep pressure change, one round end contains the entire segment.
  if (lengthSquared <= radiusChange ** 2) {
    const larger = start.radius > end.radius ? start : end;
    return (x: number, y: number) => Math.hypot(x - larger.x, y - larger.y) - larger.radius;
  }

  // A taper shifts the closest brush position towards the wider end.
  // The slope comes from the common tangent of the two endpoint circles.
  const slope = radiusChange / Math.sqrt(lengthSquared - radiusChange ** 2);
  return (x: number, y: number) => {
    const offsetX = x - start.x;
    const offsetY = y - start.y;
    const along = offsetX * deltaX + offsetY * deltaY;
    const across = Math.abs(offsetX * deltaY - offsetY * deltaX);
    const fraction = Math.max(0, Math.min(1, (along + across * slope) / lengthSquared));
    const distance = Math.hypot(offsetX - fraction * deltaX, offsetY - fraction * deltaY);
    return distance - (start.radius + fraction * radiusChange);
  };
}

function coverSegment(
  coverage: Map<number, number>,
  image: Raster,
  start: BrushPoint,
  end: BrushPoint,
) {
  const left = Math.max(0, Math.floor(Math.min(start.x - start.radius, end.x - end.radius)));
  const top = Math.max(0, Math.floor(Math.min(start.y - start.radius, end.y - end.radius)));
  const right = Math.min(image.width, Math.ceil(Math.max(start.x + start.radius, end.x + end.radius)));
  const bottom = Math.min(image.height, Math.ceil(Math.max(start.y + start.radius, end.y + end.radius)));
  const distance = distanceToEdge(start, end);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const alpha = Math.min(1, 0.5 - distance(x + 0.5, y + 0.5));
      if (alpha <= 0) continue;
      const index = (y * image.width + x) * 4;
      // Adjacent segments share a cap. Blend it just once over earlier strokes.
      coverage.set(index, Math.max(coverage.get(index) ?? 0, alpha));
    }
  }
}

function blendStroke(
  pixels: Uint8ClampedArray,
  coverage: Map<number, number>,
  ink: ReturnType<typeof parseHexColour>,
) {
  for (const [index, opacity] of coverage) {
    const remaining = (pixels[index + 3]! / 255) * (1 - opacity);
    const alpha = opacity + remaining;
    pixels[index] = (ink.red * opacity + pixels[index]! * remaining) / alpha;
    pixels[index + 1] = (ink.green * opacity + pixels[index + 1]! * remaining) / alpha;
    pixels[index + 2] = (ink.blue * opacity + pixels[index + 2]! * remaining) / alpha;
    pixels[index + 3] = alpha * 255;
  }
}

export function rasterizeDrawnSignature({ strokes, paddingPixels = 8, scale = 1 }: {
  strokes: readonly DrawnStroke[];
  paddingPixels?: number;
  scale?: number;
}): Raster {
  if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(paddingPixels) || paddingPixels < 0) {
    throw new RangeError("Signature scale must be positive and padding cannot be negative.");
  }

  const minimumRadius = 0.5 / scale;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const paths = strokes.map(({ points, baseWidthPixels, inkColour }) => {
    const path = points.map(({ x, y, pressure }) => {
      const rawRadius = computeStrokeWidth({ baseWidthPixels, pressure }) / 2;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rawRadius) || rawRadius <= 0) {
        throw new RangeError("Signature points need finite coordinates and a positive width.");
      }
      // Keep every stroke at least one export pixel wide so thin strokes never vanish.
      const radius = Math.max(rawRadius, minimumRadius);
      left = Math.min(left, x - radius);
      top = Math.min(top, y - radius);
      right = Math.max(right, x + radius);
      bottom = Math.max(bottom, y + radius);
      return { x, y, radius };
    });
    return { path, ink: parseHexColour(signatureInkHex[inkColour]) };
  });
  if (left === Infinity) throw new EmptySignatureError();

  const width = Math.ceil((right - left + 2 * paddingPixels) * scale);
  const height = Math.ceil((bottom - top + 2 * paddingPixels) * scale);
  const image = { width, height, pixels: new Uint8ClampedArray(width * height * 4) };
  for (const { path, ink } of paths) {
    const coverage = new Map<number, number>();
    let previous: BrushPoint | undefined;
    for (const point of path) {
      const current = {
        x: (point.x - left + paddingPixels) * scale,
        y: (point.y - top + paddingPixels) * scale,
        radius: point.radius * scale,
      };
      if (previous || path.length === 1) coverSegment(coverage, image, previous ?? current, current);
      previous = current;
    }
    blendStroke(image.pixels, coverage, ink);
  }
  return image;
}
