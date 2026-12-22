import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { inkFromText } from "./ink.ts";

/**
 * In shares of the letter size: how wide a letter is, how far it swings outside its space, and how far it climbs above
 * the one before, as joined Arabic letters do. Each letter is a solid box, as wide as Dancing Script's W.
 */
const usualFont = { wide: 0.9, swing: 0.1, climb: 0 };
class BoxCanvas {
  static last: BoxCanvas;
  static letters = usualFont;
  font = "";
  lineJoin = "miter";
  filledAt: number[] = [];
  outlinedAt: number[] | null = null;
  isClipped = false;
  readonly width: number;
  readonly height: number;
  readonly #data: Uint8ClampedArray;
  constructor(width: number, height: number) {
    [this.width, this.height] = [width, height];
    this.#data = new Uint8ClampedArray(width * height * 4);
    BoxCanvas.last = this;
  }
  get letterSize() { return Number.parseFloat(this.font); }
  getContext() { return this; }
  getImageData() { return { data: this.#data, width: this.width, height: this.height }; }
  measureText(text: string) {
    const { wide, swing, climb } = BoxCanvas.letters;
    const width = text.length * this.letterSize * wide;
    return {
      width, actualBoundingBoxLeft: this.letterSize * swing, actualBoundingBoxRight: width + this.letterSize * swing,
      actualBoundingBoxAscent: this.letterSize * (0.7 + text.length * climb), actualBoundingBoxDescent: this.letterSize * 0.2,
    };
  }
  fillText(text: string, x: number, y: number) {
    this.filledAt = [x, y];
    const box = this.measureText(text);
    const [left, right, top, bottom] = [x - box.actualBoundingBoxLeft, x + box.actualBoundingBoxRight, y - box.actualBoundingBoxAscent, y + box.actualBoundingBoxDescent].map(Math.round) as [number, number, number, number];
    this.isClipped = left < 0 || top < 0 || right > this.width || bottom > this.height;
    for (let row = top; row < bottom; row++) for (let column = left; column < right; column++) this.#data[(row * this.width + column) * 4 + 3] = 255;
  }
  strokeText(_text: string, x: number, y: number) { this.outlinedAt = [x, y]; }
}
beforeEach(() => { vi.stubGlobal("OffscreenCanvas", BoxCanvas); });
afterEach(() => { vi.unstubAllGlobals(); BoxCanvas.letters = usualFont; });

/** Traces a name of that many letters, which must come out in one piece and whole. */
function trace(count: number) {
  const ink = inkFromText({ text: "W".repeat(count), fontFamily: "cursive", direction: "ltr" })!;
  const canvas = BoxCanvas.last;
  expect({ pieces: ink.edges.length, isClipped: canvas.isClipped }).toEqual({ pieces: 1, isClipped: false });
  // An older iPhone's canvas holds twice this area, and an older browser's is at most 32,767 pixels long.
  expect(canvas.width * canvas.height).toBeLessThan(8_100_000);
  expect(Math.max(canvas.width, canvas.height)).toBeLessThan(32_767);
  return { ink, canvas };
}

test.each([1, 12, 80])("Rule: a name of %i letters is traced whole, with letters large enough to keep their thinnest strokes", (count) => {
  const { ink, canvas: { letterSize, outlinedAt } } = trace(count);
  expect(ink.width).toBeCloseTo((count * 0.9 + 0.2) * letterSize, -1);
  expect(ink.height).toBeCloseTo(0.9 * letterSize, -1);
  expect(letterSize).toBeGreaterThanOrEqual(160);
  expect(outlinedAt).toBeNull();
});

test("Rule: a name whose joined letters climb the page fits too, and an outline keeps the strokes of its smaller letters", () => {
  BoxCanvas.letters = { ...usualFont, climb: 0.1 };
  const { canvas: { letterSize, lineJoin, filledAt, outlinedAt } } = trace(80);
  expect(letterSize).toBeGreaterThan(100);
  expect(letterSize).toBeLessThan(160);
  expect({ lineJoin, outlinedAt }).toEqual({ lineJoin: "round", outlinedAt: filledAt });
});

test("Rule: a name of very wide letters stays within the longest canvas a browser has", () => {
  BoxCanvas.letters = { ...usualFont, wide: 8 };
  trace(40);
});
