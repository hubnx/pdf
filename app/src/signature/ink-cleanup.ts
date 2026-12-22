import { parseHexColour } from "../theme/contrast.ts";
import { signatureInkHex, type SignatureInkColour } from "./draw.ts";

export interface RgbaImageBuffer {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

export type InkRecolourTarget = "original" | SignatureInkColour;

export class InvalidInkPhotoError extends Error {
  override name = "InvalidInkPhotoError";
}

export class NoInkDetectedError extends Error {
  override name = "NoInkDetectedError";
}

function luminance(pixels: Uint8ClampedArray, offset: number): number {
  return 0.2126 * pixels[offset]! + 0.7152 * pixels[offset + 1]! + 0.0722 * pixels[offset + 2]!;
}

function paperLuminance({ width, height, pixels }: RgbaImageBuffer): number {
  const border: number[] = [];
  function sample(x: number, y: number) {
    const offset = (y * width + x) * 4;
    if (pixels[offset + 3]) border.push(luminance(pixels, offset));
  }

  for (let x = 0; x < width; x++) {
    sample(x, 0);
    if (height > 1) sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sample(0, y);
    if (width > 1) sample(width - 1, y);
  }

  // Prefer the brighter paper when a shadow or pen stroke crosses an edge.
  border.sort((left, right) => left - right);
  return border[Math.floor(border.length * 0.75)] ?? 255;
}

export function removePaperBackground({
  image,
  sensitivity = 0.5,
  recolour = "original",
  trimPaddingPixels = 4,
}: {
  image: RgbaImageBuffer;
  sensitivity?: number;
  recolour?: InkRecolourTarget;
  trimPaddingPixels?: number;
}): RgbaImageBuffer {
  const { width, height, pixels } = image;
  if (
    !Number.isSafeInteger(width) || width <= 0 ||
    !Number.isSafeInteger(height) || height <= 0 ||
    pixels.byteLength !== width * height * 4
  ) {
    throw new InvalidInkPhotoError("The photo dimensions and pixel data must match.");
  }
  if (!Number.isFinite(sensitivity) || sensitivity < 0 || sensitivity > 1) {
    throw new InvalidInkPhotoError("Choose a sensitivity between 0 and 1.");
  }
  if (!Number.isSafeInteger(trimPaddingPixels) || trimPaddingPixels < 0) {
    throw new InvalidInkPhotoError("Padding must be a whole number of zero or more pixels.");
  }

  const paper = paperLuminance(image);
  // At normal sensitivity, ignore shadows up to 15% darker than the paper.
  // Higher sensitivity brings fainter strokes into the same smooth transition.
  const paperThreshold = paper * (0.75 + 0.2 * sensitivity);
  const inkThreshold = paperThreshold - paper * 0.45;
  const alpha = new Uint8ClampedArray(width * height);
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const offset = index * 4;
      const light = luminance(pixels, offset);
      if (light >= paperThreshold) continue;
      const coverage = Math.min(1, (paperThreshold - light) / (paperThreshold - inkThreshold));
      alpha[index] = pixels[offset + 3]! * coverage * coverage * (3 - 2 * coverage);
      if (!alpha[index]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }

  if (right < 0) {
    throw new NoInkDetectedError("No ink was found. Try a clearer photo or increase sensitivity.");
  }

  left = Math.max(0, left - trimPaddingPixels);
  top = Math.max(0, top - trimPaddingPixels);
  const croppedWidth = Math.min(width, right + 1 + trimPaddingPixels) - left;
  const croppedHeight = Math.min(height, bottom + 1 + trimPaddingPixels) - top;
  const output = new Uint8ClampedArray(croppedWidth * croppedHeight * 4);
  const colour = recolour === "original" ? undefined : parseHexColour(signatureInkHex[recolour]);
  for (let y = 0; y < croppedHeight; y++) {
    for (let x = 0; x < croppedWidth; x++) {
      const index = (top + y) * width + left + x;
      const target = (y * croppedWidth + x) * 4;
      if (!alpha[index]) continue;
      output[target] = colour?.red ?? pixels[index * 4]!;
      output[target + 1] = colour?.green ?? pixels[index * 4 + 1]!;
      output[target + 2] = colour?.blue ?? pixels[index * 4 + 2]!;
      output[target + 3] = alpha[index]!;
    }
  }
  return { width: croppedWidth, height: croppedHeight, pixels: output };
}
