import { expect, test } from "vitest";
import {
  clampZoomScale, computeFitScale, MAX_ZOOM_SCALE, MIN_ZOOM_SCALE, type PageRotation,
  rotateClockwise, rotateCounterClockwise, stepZoom, ZOOM_PRESETS,
} from "./zoom.ts";

test("zoom stays within safe bounds and rejects invalid numbers", () => {
  expect(clampZoomScale(0.1)).toBe(0.25);
  expect(clampZoomScale(1.2)).toBe(1.2);
  expect(clampZoomScale(5)).toBe(4);
  for (const scale of [0, -1, NaN]) expect(() => clampZoomScale(scale)).toThrow(RangeError);
});

test("fit modes allow padding on each side of portrait and landscape pages", () => {
  const viewport = { viewportWidth: 820, viewportHeight: 620, paddingPixels: 10 };
  const portrait = { ...viewport, pageWidth: 400, pageHeight: 800 };
  const landscape = { ...viewport, pageWidth: 800, pageHeight: 400 };
  expect(computeFitScale({ ...portrait, mode: "fit-width" })).toBe(2);
  expect(computeFitScale({ ...portrait, mode: "fit-page" })).toBe(0.75);
  expect(computeFitScale({ ...landscape, mode: "fit-width" })).toBe(1);
  expect(computeFitScale({ ...landscape, mode: "fit-page" })).toBe(1);
});

test("fit scales respect zoom limits and require positive dimensions", () => {
  const page = { pageWidth: 100, pageHeight: 100, viewportWidth: 600, viewportHeight: 600 };
  expect(computeFitScale({ ...page, mode: "fit-page" })).toBe(MAX_ZOOM_SCALE);
  expect(computeFitScale({ ...page, mode: "fit-width", viewportWidth: 10 })).toBe(MIN_ZOOM_SCALE);
  for (const dimension of Object.keys(page)) {
    expect(() => computeFitScale({ ...page, mode: "fit-page", [dimension]: 0 })).toThrow(RangeError);
  }
});

test("zoom steps walk the presets in both directions and stop at the limits", () => {
  let currentScale = MIN_ZOOM_SCALE;
  for (const expected of [...ZOOM_PRESETS, MAX_ZOOM_SCALE]) {
    currentScale = stepZoom({ currentScale, direction: "in" });
    expect(currentScale).toBe(expected);
  }
  for (const expected of [...ZOOM_PRESETS.slice(0, -1).reverse(), MIN_ZOOM_SCALE, MIN_ZOOM_SCALE]) {
    currentScale = stepZoom({ currentScale, direction: "out" });
    expect(currentScale).toBe(expected);
  }
  expect(stepZoom({ currentScale: 1.1, direction: "out" })).toBe(1);
  expect(stepZoom({ currentScale: 1.1, direction: "in" })).toBe(1.25);
});

test("quarter turns wrap in both directions", () => {
  let rotation: PageRotation = 0;
  for (const expected of [90, 180, 270, 0]) {
    const next = rotateClockwise(rotation);
    expect(next).toBe(expected);
    expect(rotateCounterClockwise(next)).toBe(rotation);
    rotation = next;
  }
});
