import { expect, test } from "vitest";
import { inkPath, traceInk, type Ink } from "./trace.ts";

/** A picture whose pixels are covered as far as `distance` says: negative inside the ink, zero at its edge. */
function picture(width: number, height: number, distance: (x: number, y: number) => number) {
  const coverage = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) coverage[y * width + x] = 255 * (0.5 - distance(x, y));
  return { coverage, width, height };
}
const circle = (centreX: number, centreY: number, radius: number) => (x: number, y: number) => Math.hypot(x - centreX, y - centreY) - radius;

/** Positive one way round, negative the other. */
function signedArea(points: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < points.length - 2; index += 2) sum += points[index]! * points[index + 3]! - points[index + 2]! * points[index + 1]!;
  return sum / 2;
}

test("Rule: an edge follows the ink closer than a pixel, in a box that fits it", () => {
  const ink = traceInk(picture(120, 90, circle(70.3, 44.6, 25)))!;
  expect(ink.edges).toHaveLength(1);
  expect(ink.width).toBeCloseTo(50, 0);
  expect(ink.height).toBeCloseTo(50, 0);
  expect(Math.abs(signedArea(ink.edges[0]!)) / (Math.PI * 25 ** 2)).toBeCloseTo(1, 1);
  const points = [...ink.edges[0]!];
  for (let index = 0; index < points.length; index += 2) {
    expect(Math.abs(Math.hypot(points[index]! - ink.width / 2, points[index + 1]! - ink.height / 2) - 25)).toBeLessThan(0.5);
  }
});

test("Rule: a hole runs the other way round its ink, so filling leaves it empty", () => {
  const ring = traceInk(picture(100, 100, (x, y) => Math.abs(Math.hypot(x - 50, y - 50) - 30) - 6))!;
  expect(ring.edges.map(signedArea).map(Math.sign).sort()).toEqual([-1, 1]);
});

test("Rule: every separate stroke is kept, dirt is not, and ink at the picture's border still closes", () => {
  const strokes = [circle(0, 0, 12), circle(99, 30, 10), circle(50, 30, 8), circle(30, 50, 1)];
  const ink = traceInk({ ...picture(100, 60, (x, y) => Math.min(...strokes.map((distance) => distance(x, y)))), smallest: 12 })!;
  expect(ink.edges).toHaveLength(3);
  expect(new Set(ink.edges.map(signedArea).map(Math.sign)).size).toBe(1);
  for (const points of ink.edges) {
    // It starts halfway along its first side and ends at that side's end, so a rounded edge closes on itself.
    const [x, y, ...end] = [points[0]!, points[1]!, ...points.slice(-4)];
    expect(x).toBeCloseTo((end[0]! + end[2]!) / 2, 3);
    expect(y).toBeCloseTo((end[1]! + end[3]!) / 2, 3);
  }
});

test("Rule: two strokes that meet at a corner are traced apart and closed", () => {
  const coverage = new Uint8ClampedArray(20 * 20);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if ((x >= 5 && x < 10 && y >= 5 && y < 10) || (x >= 10 && x < 15 && y >= 10 && y < 15)) coverage[y * 20 + x] = 255;
  expect(traceInk({ coverage, width: 20, height: 20 })!.edges).toHaveLength(2);
});

test("Rule: a hairline thinner than half a pixel keeps both its sides", () => {
  const ink = traceInk({ coverage: new Uint8ClampedArray(200).fill(150), width: 200, height: 1 })!;
  expect(ink.edges).toHaveLength(1);
  expect(ink.height).toBeGreaterThan(0.25);
  expect(Math.abs(signedArea(ink.edges[0]!))).toBeGreaterThan(50);
});

test("Rule: a hairline keeps its whole length", () => {
  for (const [length, covered] of [[106, 140], [200, 150], [63, 200]] as const) {
    const ink = traceInk({ coverage: new Uint8ClampedArray(length).fill(covered), width: length, height: 1 })!;
    // Its ends lie between the last pixel and the clear one after it.
    expect(ink.width).toBeCloseTo(length - 1 + 2 * (1 - 127.5 / covered), 3);
  }
});

test("Rule: a speck or a pinhole counts only from the size asked for", () => {
  const coverage = new Uint8ClampedArray(30 * 30);
  for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) coverage[y * 30 + x] = Math.abs(x - 15) < 2 && Math.abs(y - 15) < 2 ? 0 : 255;
  expect(traceInk({ coverage, width: 30, height: 30 })!.edges).toHaveLength(2);
  expect(traceInk({ coverage, width: 30, height: 30, smallest: 12 })!.edges).toHaveLength(1);
});

test("Rule: an edge with thousands of teeth is traced, however long", () => {
  const [width, height] = [6400, 6];
  const coverage = Uint8ClampedArray.from({ length: width * height }, (_, pixel) => {
    const [x, y] = [pixel % width, Math.floor(pixel / width)];
    return (y > 0 && y < 5) || x % 2 === 0 ? 255 : 0;
  });
  expect(traceInk({ coverage, width, height })!.edges).toHaveLength(1);
});

test("Rule: blank paper gives no ink", () => {
  expect(traceInk({ coverage: new Uint8ClampedArray(200), width: 20, height: 10 })).toBeNull();
});

test("Rule: long straight sides keep points along them, so rounding never eats a corner", () => {
  const ink = traceInk(picture(200, 60, (x, y) => Math.max(Math.abs(x - 100) - 80, Math.abs(y - 30) - 10)))!;
  const points = ink.edges[0]!;
  for (let index = 2; index < points.length; index += 2) {
    expect(Math.hypot(points[index]! - points[index - 2]!, points[index + 1]! - points[index - 1]!)).toBeLessThanOrEqual(8.01);
  }
});

test("The path for a preview is made of closed curves", () => {
  const square: Ink = { edges: [Float32Array.of(5, 0, 10, 0, 10, 10, 0, 10, 0, 0, 10, 0)], width: 10, height: 10 };
  expect(inkPath(square)).toBe("M5 0Q10 0 10 5Q10 10 5 10Q0 10 0 5Q0 0 5 0Z");
});
