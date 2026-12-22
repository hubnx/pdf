import { expect, test } from "vitest";
import { parseHexColour } from "../theme/contrast.ts";
import { signatureInkHex } from "./draw.ts";
import {
  InvalidInkPhotoError,
  NoInkDetectedError,
  removePaperBackground,
  type RgbaImageBuffer,
} from "./ink-cleanup.ts";

const offWhite = [235, 232, 224, 255];
const ink = [20, 30, 60, 255];

function paper(colour = offWhite): RgbaImageBuffer {
  const width = 21;
  const height = 17;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(colour, offset);
  return { width, height, pixels };
}

function pixel(image: RgbaImageBuffer, x: number, y: number) {
  const offset = (y * image.width + x) * 4;
  return Array.from(image.pixels.subarray(offset, offset + 4));
}

test("light and off-white paper backgrounds become fully transparent while dark ink stays opaque", () => {
  for (const colour of [offWhite, [255, 255, 255, 255]]) {
    const image = paper(colour);
    for (let x = 6; x <= 12; x++) image.pixels.set(ink, (9 * image.width + x) * 4);
    for (let y = 6; y <= 9; y++) image.pixels.set(ink, (y * image.width + 6) * 4);

    const result = removePaperBackground({ image });
    expect(result.width).toBe(7 + 8);
    expect(result.height).toBe(4 + 8);
    for (const x of [0, result.width - 1]) {
      for (const y of [0, result.height - 1]) expect(pixel(result, x, y)[3]).toBe(0);
    }
    expect(pixel(result, 4, 4)).toEqual(ink);
    expect(pixel(result, 10, 7)[3]).toBeGreaterThanOrEqual(200);
    expect(pixel(result, 10, 4)[3]).toBe(0);
  }
});

test("shadowed paper sets the threshold from the border and padding stops at the photo edge", () => {
  const image = paper([180, 180, 180, 255]);
  image.pixels.set([165, 165, 165, 255], 4);
  image.pixels.set(ink, 0);
  const result = removePaperBackground({ image, trimPaddingPixels: 1 });
  expect([result.width, result.height]).toEqual([2, 2]);
  expect(pixel(result, 0, 0)).toEqual(ink);
  expect(pixel(result, 1, 0)[3]).toBe(0);
});

test("recolour option maps ink to black, blue, or red while keeping alpha", () => {
  const image = paper();
  const edge = [135, 145, 165, 255];
  image.pixels.set(ink, 0);
  image.pixels.set(edge, 4);
  const options = { image, trimPaddingPixels: 0 };
  const original = removePaperBackground(options);
  const edgeAlpha = pixel(original, 1, 0)[3];
  expect(edgeAlpha).toBeGreaterThan(0);
  expect(edgeAlpha).toBeLessThan(255);
  expect(pixel(original, 1, 0).slice(0, 3)).toEqual(edge.slice(0, 3));

  for (const recolour of ["black", "blue", "red"] as const) {
    const { red, green, blue } = parseHexColour(signatureInkHex[recolour]);
    const result = removePaperBackground({ ...options, recolour });
    expect(Array.from(result.pixels)).toEqual([red, green, blue, 255, red, green, blue, edgeAlpha]);
  }
  expect(pixel(image, 1, 0)).toEqual(edge);
});

test("recoloured photos follow changes to the drawing palette", () => {
  const image = paper();
  image.pixels.set(ink, 0);
  const previous = signatureInkHex.blue;
  try {
    signatureInkHex.blue = "#102030";
    const result = removePaperBackground({ image, recolour: "blue" });
    expect(pixel(result, 0, 0)).toEqual([16, 32, 48, 255]);
  } finally {
    signatureInkHex.blue = previous;
  }
});

test("higher sensitivity reveals faint ink without reviving transparent pixels", () => {
  const image = paper();
  image.pixels.set([185, 185, 185, 255], 0);
  image.pixels.set([0, 0, 0, 0], 4);
  image.pixels.set([0, 0, 0, 128], 8);
  const faintAlpha = (sensitivity: number) =>
    pixel(removePaperBackground({ image, sensitivity }), 0, 0)[3]!;
  expect(faintAlpha(0)).toBe(0);
  expect(faintAlpha(0.5)).toBeGreaterThan(0);
  expect(faintAlpha(1)).toBeGreaterThan(faintAlpha(0.5));
  const result = removePaperBackground({ image, sensitivity: 0, trimPaddingPixels: 0 });
  expect(Array.from(result.pixels)).toEqual([0, 0, 0, 128]);
});

test("blank paper photo fails loudly", () => {
  expect(() => removePaperBackground({ image: paper() })).toThrow(NoInkDetectedError);
});

test("invalid pixel buffer fails loudly", () => {
  const image = paper();
  expect(() => removePaperBackground({ image: { ...image, width: 1 } })).toThrow(InvalidInkPhotoError);
  expect(() => removePaperBackground({
    image: { width: 0, height: 1, pixels: new Uint8ClampedArray() },
  })).toThrow(InvalidInkPhotoError);
});

test("invalid sensitivity and padding fail loudly", () => {
  const image = paper();
  for (const options of [{ sensitivity: -1 }, { sensitivity: 1.1 }, { trimPaddingPixels: 0.5 }]) {
    expect(() => removePaperBackground({ image, ...options })).toThrow(InvalidInkPhotoError);
  }
});
