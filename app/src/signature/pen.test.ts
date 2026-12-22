import { expect, test } from "vitest";
import { strokeDabs, type PenPoint } from "./pen.ts";

const line = (step: number, pressure: number | null = null): PenPoint[] =>
  Array.from({ length: 12 }, (_, index) => ({ x: index * step, y: 40, time: index * 10, pressure }));
const lastRadius = (points: PenPoint[]) => strokeDabs(points).at(-1)!.radius;

test("Rule: a stroke starts and ends where the pen did, with no gap between its dabs", () => {
  const points: PenPoint[] = [[0, 0], [30, 5], [32, 40], [80, 42]].map(([x, y], index) => ({ x: x!, y: y!, time: index * 16, pressure: null }));
  const dabs = strokeDabs(points);
  expect(dabs[0]).toMatchObject({ x: 0, y: 0 });
  expect(dabs.at(-1)).toMatchObject({ x: 80, y: 42 });
  dabs.slice(1).forEach((dab, index) => {
    expect(Math.hypot(dab.x - dabs[index]!.x, dab.y - dabs[index]!.y)).toBeLessThan(1.1);
  });
});

test("Rule: a harder pen makes a wider stroke, and without pressure a slower hand does", () => {
  expect(lastRadius(line(5, 0.9))).toBeGreaterThan(1.5 * lastRadius(line(5, 0.2)));
  expect(lastRadius(line(2))).toBeGreaterThan(1.5 * lastRadius(line(40)));
});

test("Rule: a tap leaves a dot, and nothing leaves nothing", () => {
  expect(strokeDabs([{ x: 3, y: 4, time: 0, pressure: null }])).toEqual([{ x: 3, y: 4, radius: 2 }]);
  expect(strokeDabs([])).toEqual([]);
});

test("Rule: a pen pressed harder where it stands still leaves a wider dot", () => {
  const press = (pressure: number, time: number): PenPoint => ({ x: 10, y: 10, time, pressure });
  const widest = (points: PenPoint[]) => Math.max(...strokeDabs(points).map(({ radius }) => radius));
  expect(widest([press(0, 0), press(0.5, 8), press(1, 16)])).toBeGreaterThan(2 * widest([press(0, 0)]));
});

test("Rule: points with the same place or time, which a pen sends, never break the line", () => {
  const still: PenPoint[] = Array.from({ length: 5 }, () => ({ x: 10, y: 10, time: 7, pressure: 0 }));
  for (const { x, y, radius } of strokeDabs(still)) expect([x, y, radius].every(Number.isFinite) && radius > 0).toBe(true);
});
