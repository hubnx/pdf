import { expect, test } from "vitest";
import { placeShape, shapeNames } from "./shapes.ts";

const page = [10, 20, 400, 600] as const;

test("Rule: every shape sits round the point it was placed at, inside its box", () => {
  for (const shape of shapeNames) {
    const { points, rect: [left, bottom, right, top], thickness } = placeShape({ shape, x: 200, y: 300, rotation: 0, page });
    expect((left! + right!) / 2, shape).toBeCloseTo(200, -1);
    expect((bottom! + top!) / 2, shape).toBeCloseTo(300, -1);
    for (const line of points) for (let index = 0; index < line.length; index += 2) {
      expect(line[index]! - thickness / 2).toBeGreaterThanOrEqual(left!);
      expect(line[index]! + thickness / 2).toBeLessThanOrEqual(right!);
      expect(line[index + 1]! - thickness / 2).toBeGreaterThanOrEqual(bottom!);
      expect(line[index + 1]! + thickness / 2).toBeLessThanOrEqual(top!);
    }
  }
});

test("Rule: a shape placed at a corner of the page lies wholly on it, however the page is turned", () => {
  for (const shape of shapeNames) for (const rotation of [0, 90, 180, 270]) for (const [x, y] of [[10, 20], [400, 600]] as const) {
    const { rect: [left, bottom, right, top] } = placeShape({ shape, x, y, rotation, page });
    const [across, up] = x === 10 ? [left! - 10, bottom! - 20] : [400 - right!, 600 - top!];
    expect([across, up], `${shape} ${rotation}`).toEqual([expect.closeTo(0), expect.closeTo(0)]);
  }
});

test("Rule: a tick is drawn upright on a page stored turned", () => {
  // A page turned clockwise by 90 shows its own right edge at the bottom, so up on screen is left on the page.
  const end = (rotation: number) => { const [x, y] = placeShape({ shape: "tick", x: 0, y: 0, rotation, page: [-50, -50, 50, 50] }).points.at(-1)!.slice(-2); return [x! + 0, y! + 0]; };
  expect(end(0)).toEqual([5.5, 5]);
  expect(end(90)).toEqual([-5, 5.5]);
  expect(end(180)).toEqual([-5.5, -5]);
  expect(end(270)).toEqual([5, -5.5]);
});
