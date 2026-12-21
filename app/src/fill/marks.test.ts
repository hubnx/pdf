import { expect, test } from "vitest";
import { computeCombedCharacterPositions, type FlatPdfMark, formatDateMark, InvalidMarkError, validateFlatPdfMark } from "./marks.ts";

const common = { id: "a", colourHex: "#ae123F", pageNumber: 1 };
const position = { x: 0, y: 0.5 };
const text = { ...common, kind: "text", position, text: "AB", fontSizePoints: 12 } as const;
const stroke = { ...common, bounds: { ...position, width: 1, height: 0.5 }, strokeWidthPoints: 1 };
const date = { ...common, kind: "date", position, isoDate: "2026-03-01", format: "YYYY-MM-DD", fontSizePoints: 12 } as const;

test("all eight flat-PDF mark kinds validate cleanly", () => {
  const marks: FlatPdfMark[] = [
    text, { ...text, comb: { boxCount: 2, boxWidthRatio: 0.1 } },
    { ...stroke, kind: "tick" }, { ...stroke, kind: "cross" },
    { ...stroke, kind: "circle" }, { ...stroke, kind: "rectangle" },
    { ...common, kind: "dot", centre: position, radiusRatio: 0.01 },
    date, { ...common, kind: "line", start: position, end: { x: 1, y: 1 }, strokeWidthPoints: 2 },
  ];
  for (const mark of marks) validateFlatPdfMark(mark);
});

test("combed text centres each grapheme in its box and stops at boxCount", () => {
  expect(computeCombedCharacterPositions({
    text: "A😀e\u0301X", startX: 0.125, boxWidthRatio: 0.25, boxCount: 3,
  })).toEqual([
    { character: "A", centreX: 0.25 }, { character: "😀", centreX: 0.5 }, { character: "e\u0301", centreX: 0.75 },
  ]);
});

test("the last comb box may end at the page edge but cannot extend past it", () => {
  const comb = { boxCount: 2, boxWidthRatio: 0.2 };
  const at = (x: number) => ({ ...text, position: { ...position, x }, comb });
  validateFlatPdfMark(at(0.6));
  expect(() => validateFlatPdfMark(at(0.65))).toThrow(InvalidMarkError);
});

test("date formatting is timezone-independent and refuses impossible dates", () => {
  expect(formatDateMark(date)).toBe("2026-03-01");
  expect(formatDateMark({ ...date, format: "MM/DD/YYYY" })).toBe("03/01/2026");
  expect(formatDateMark({ ...date, format: "DD/MM/YYYY" })).toBe("01/03/2026");
  expect(formatDateMark({ ...date, format: "D MMM YYYY" })).toBe("1 Mar 2026");
  for (const isoDate of ["2026-02-30", "2026-13-01", "2026-3-1", "03/01/2026"]) {
    expect(() => formatDateMark({ ...date, isoDate })).toThrow(InvalidMarkError);
    expect(() => validateFlatPdfMark({ ...stroke, ...date, isoDate })).toThrow(InvalidMarkError);
  }
});

test("out-of-bounds coordinates, invalid hex colours, pages and sizes fail loudly", () => {
  const invalid: FlatPdfMark[] = [
    ...[-1, 1.01, NaN].map(x => ({ ...text, position: { x, y: 0 } })),
    ...["blue", "#abc", "#00zz00"].map(colourHex => ({ ...text, colourHex })),
    ...[0, 1.5].map(pageNumber => ({ ...text, pageNumber })),
    { ...text, fontSizePoints: 0 }, { ...stroke, kind: "tick", strokeWidthPoints: -1 },
    { ...stroke, kind: "circle", bounds: { ...stroke.bounds, width: 0 } },
    { ...stroke, kind: "rectangle", bounds: { ...stroke.bounds, y: 0.9 } },
  ];
  for (const mark of invalid) expect(() => validateFlatPdfMark(mark)).toThrow(InvalidMarkError);
});
