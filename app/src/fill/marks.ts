import { InvalidColourError, parseHexColour } from "../theme/contrast.ts";

export type DateMarkFormat = "YYYY-MM-DD" | "MM/DD/YYYY" | "DD/MM/YYYY" | "D MMM YYYY";
export interface NormalizedPoint { x: number; y: number }
export interface NormalizedRect extends NormalizedPoint { width: number; height: number }

type BoundedStroke = { bounds: NormalizedRect; strokeWidthPoints: number };
type Comb = { boxCount: number; boxWidthRatio: number };

export type FlatPdfMark = { id: string; pageNumber: number; colourHex: string } & (
  | { kind: "text"; position: NormalizedPoint; text: string; fontSizePoints: number; comb?: Comb }
  | ({ kind: "tick" } & BoundedStroke)
  | ({ kind: "cross" } & BoundedStroke)
  | { kind: "dot"; centre: NormalizedPoint; radiusRatio: number }
  | ({ kind: "circle" } & BoundedStroke)
  | ({ kind: "rectangle" } & BoundedStroke)
  | { kind: "date"; position: NormalizedPoint; isoDate: string; format: DateMarkFormat; fontSizePoints: number }
  | { kind: "line"; start: NormalizedPoint; end: NormalizedPoint; strokeWidthPoints: number }
);

export class InvalidMarkError extends Error {
  readonly code = "INVALID_FLAT_MARK";
  readonly name = "InvalidMarkError";
}

const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export function formatDateMark({ isoDate, format }: { isoDate: string; format: DateMarkFormat }): string {
  const date = new Date(isoDate);
  // Round-trip in UTC because Date rolls some impossible days into the next month.
  if (isoDate.length !== 10 || date.toJSON() !== `${isoDate}T00:00:00.000Z`) {
    throw new InvalidMarkError("Enter a valid date in YYYY-MM-DD format.");
  }
  const [year, month, day] = isoDate.split("-");
  switch (format) {
    case "YYYY-MM-DD": return isoDate;
    case "MM/DD/YYYY": return `${month}/${day}/${year}`;
    case "DD/MM/YYYY": return `${day}/${month}/${year}`;
    case "D MMM YYYY": return `${date.getUTCDate()} ${shortMonth.format(date)} ${year}`;
  }
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
type CombedCharacter = { character: string; centreX: number };

export function computeCombedCharacterPositions({ text, startX, boxCount, boxWidthRatio }:
  Comb & { text: string; startX: number }): readonly CombedCharacter[] {
  const positions: CombedCharacter[] = [];
  for (const { segment } of graphemes.segment(text)) {
    if (positions.length >= boxCount) break;
    positions.push({ character: segment, centreX: startX + (positions.length + 0.5) * boxWidthRatio });
  }
  return positions;
}

function validatePoint({ x, y }: NormalizedPoint) {
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) throw new InvalidMarkError("Place the mark within the page.");
}

function validateSize(value: number, maximum = Infinity) {
  if (!Number.isFinite(value) || value <= 0 || value > maximum) {
    throw new InvalidMarkError("Choose a positive mark size that fits the page.");
  }
}

function validateCount(value: number, label: string) {
  if (!Number.isInteger(value) || value < 1) throw new InvalidMarkError(`${label} must be a positive integer.`);
}

export function validateFlatPdfMark(mark: FlatPdfMark): void {
  validateCount(mark.pageNumber, "Page number");
  const colourMessage = "Choose a colour in #RRGGBB format.";
  if (mark.colourHex.length !== 7) throw new InvalidMarkError(colourMessage);
  try {
    parseHexColour(mark.colourHex);
  } catch (error) {
    if (!(error instanceof InvalidColourError)) throw error;
    throw new InvalidMarkError(colourMessage);
  }

  if (mark.kind === "dot") {
    validatePoint(mark.centre);
    validateSize(mark.radiusRatio, 1);
    return;
  }
  if (mark.kind === "text" || mark.kind === "date") {
    validatePoint(mark.position);
    validateSize(mark.fontSizePoints);
    if (mark.kind === "date") formatDateMark(mark);
    else if (mark.comb) {
      const { boxCount, boxWidthRatio } = mark.comb;
      validateCount(boxCount, "Box count");
      validateSize(boxWidthRatio);
      validatePoint({ x: mark.position.x + boxCount * boxWidthRatio, y: mark.position.y });
    }
    return;
  }
  validateSize(mark.strokeWidthPoints);
  if (mark.kind === "line") {
    validatePoint(mark.start);
    validatePoint(mark.end);
  } else {
    const { x, y, width, height } = mark.bounds;
    validatePoint(mark.bounds);
    validateSize(width);
    validateSize(height);
    validatePoint({ x: x + width, y: y + height });
  }
}
