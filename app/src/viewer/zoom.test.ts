import { expect, test } from "vitest";
import { stepZoom } from "./zoom.ts";

test("Rule: zooming walks the usual sizes both ways and stops at the ends", () => {
  const walk = (from: number, direction: "in" | "out") => {
    const sizes = [from];
    for (let step = 0; step < 9; step++) sizes.push(stepZoom({ currentScale: sizes.at(-1)!, direction }));
    return sizes;
  };
  expect(walk(0.25, "in")).toEqual([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 4]);
  expect(walk(4, "out")).toEqual([4, 3, 2, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0.25]);
  expect(stepZoom({ currentScale: 1.1, direction: "out" })).toBe(1);
  expect(stepZoom({ currentScale: 1.1, direction: "in" })).toBe(1.25);
  // A page fitted to the window can be smaller or larger than every step.
  expect(stepZoom({ currentScale: 9, direction: "in" })).toBe(9);
  expect(stepZoom({ currentScale: 0.1, direction: "out" })).toBe(0.1);
});
