import { expect, test } from "vitest";
import {
  computeStrokeWidth,
  EmptySignatureError,
  rasterizeDrawnSignature,
  type DrawnStroke,
  type StrokePoint,
} from "./draw.ts";

function point(x: number, y: number, pressure: number | null = null): StrokePoint {
  return { x, y, pressure, timestampMilliseconds: 0 };
}

const stroke: DrawnStroke = {
  points: [point(-4, 3), point(16, 3)],
  inkColour: "black",
  baseWidthPixels: 4,
};

test("missing or zero pressure falls back to base stroke width while pen pressure modulates width", () => {
  const width = (pressure: number | null) => computeStrokeWidth({ baseWidthPixels: 10, pressure });
  expect(width(null)).toBe(10);
  expect(width(0)).toBe(10);
  expect(width(0.2)).toBeCloseTo(6.4);
  expect(width(0.5)).toBe(10);
  expect(width(1)).toBe(16);
  expect(width(1.5)).toBe(16);
  expect(width(-1)).toBe(4);
});

test.each([
  ["black", [17, 17, 17]],
  ["blue", [18, 65, 145]],
  ["red", [166, 28, 28]],
] as const)("rasterized signature has transparent background pixels and %s ink pixels", (inkColour, rgb) => {
  const { width, height, pixels } = rasterizeDrawnSignature({ strokes: [{ ...stroke, inkColour }] });
  expect([width, height]).toEqual([40, 20]);
  for (const corner of [0, width - 1, width * (height - 1), width * height - 1]) {
    expect(pixels[corner * 4 + 3]).toBe(0);
  }
  const centre = (10 * width + 20) * 4;
  expect([...pixels.slice(centre, centre + 4)]).toEqual([...rgb, 255]);
  const edge = (8 * width + 8) * 4;
  expect([...pixels.slice(edge, edge + 3)]).toEqual(rgb);
  expect(pixels[edge + 3]).toBeGreaterThan(0);
  expect(pixels[edge + 3]).toBeLessThan(255);
});

test("width changes along a segment and scaling includes the pressure radius and padding", () => {
  const { width, height, pixels } = rasterizeDrawnSignature({
    strokes: [{ ...stroke, baseWidthPixels: 10, points: [point(0, 0, 0.5), point(30, 0, 1)] }],
    paddingPixels: 1,
    scale: 2,
  });
  expect([width, height]).toEqual([90, 36]);
  const alpha = (x: number, y: number) => pixels[(y * width + x) * 4 + 3];
  expect(alpha(12, 6)).toBe(0);
  expect(alpha(42, 6)).toBe(255);
  expect(alpha(42, 4)).toBeGreaterThan(0);
  expect(alpha(42, 4)).toBeLessThan(255);
  expect(alpha(42, 3)).toBe(0);
  expect(alpha(72, 4)).toBe(255);
});

test("single taps leave round dots and separate strokes have no connecting line", () => {
  const { width, pixels } = rasterizeDrawnSignature({
    strokes: [{ ...stroke, points: [point(0, 0)] }, { ...stroke, points: [point(10, 0)] }],
    paddingPixels: 0,
  });
  expect(width).toBe(14);
  const alpha = (x: number) => pixels[(width + x) * 4 + 3];
  expect([alpha(2), alpha(7), alpha(12)]).toEqual([255, 0, 255]);
});

test("empty strokes fail loudly", () => {
  expect(() => rasterizeDrawnSignature({ strokes: [] })).toThrow(EmptySignatureError);
  expect(() => rasterizeDrawnSignature({ strokes: [{ ...stroke, points: [] }] })).toThrow(EmptySignatureError);
});

test("a short pressure jump leaves the full imprint of the wider endpoint", () => {
  const render = (points: StrokePoint[]) => rasterizeDrawnSignature({
    strokes: [{ ...stroke, baseWidthPixels: 10, points }],
    paddingPixels: 0,
  });
  const end = point(1, 0, 1);
  expect(render([point(0, 0, 0.5), end])).toEqual(render([end]));
});

test("adding a sample along a line cannot darken its edge over another ink colour", () => {
  const render = (points: StrokePoint[]) => rasterizeDrawnSignature({
    strokes: [
      { ...stroke, baseWidthPixels: 10, inkColour: "blue" },
      { points, baseWidthPixels: 3, inkColour: "red" },
    ],
    paddingPixels: 0,
  });
  const [start, end] = [point(-4, 3), point(16, 3)];
  expect(render([start, point(6, 3), end])).toEqual(render([start, end]));
});

test("every stroke keeps a minimum drawn width of one pixel at the export scale", () => {
  const tap = rasterizeDrawnSignature({
    strokes: [{ points: [point(0, 0, 0.1)], inkColour: "black", baseWidthPixels: 1 }],
    scale: 0.25,
  });
  expect([tap.width, tap.height]).toEqual([5, 5]);
  const centre = (2 * tap.width + 2) * 4;
  expect([...tap.pixels.slice(centre, centre + 4)]).toEqual([17, 17, 17, 255]);

  const cornerTap = rasterizeDrawnSignature({
    strokes: [
      { points: [point(0, 0, 0.1)], inkColour: "black", baseWidthPixels: 1 },
      { points: [point(2, 2, 0.1)], inkColour: "black", baseWidthPixels: 1 },
    ],
    paddingPixels: 0,
    scale: 0.25,
  });
  expect([cornerTap.width, cornerTap.height]).toEqual([2, 2]);
  expect(cornerTap.pixels[3]).toBe(255);
  expect(cornerTap.pixels[(cornerTap.width + 1) * 4 + 3]).toBeGreaterThan(0);

  expect(() => rasterizeDrawnSignature({
    strokes: [{ points: [point(0, 0, 0.1)], inkColour: "black", baseWidthPixels: 0 }],
    scale: 0.25,
  })).toThrow(RangeError);
});
