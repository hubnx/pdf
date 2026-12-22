// Small marks for flat forms, as pen lines. A line of two points is drawn straight, one of more is smoothed, so shapes
// with corners are made of separate lines.
export const shapeNames = ["tick", "cross", "dot", "circle", "rectangle", "line"] as const;
export type ShapeName = (typeof shapeNames)[number];

type Point = readonly [number, number];
interface Shape {
  /** Pen lines round (0, 0), as the reader sees them: to the right and up, in points. */
  lines: readonly (readonly Point[])[];
  thickness: number;
}

const circlePoints: Point[] = Array.from({ length: 34 }, (_, step) => [9 * Math.cos((step * Math.PI) / 16), 9 * Math.sin((step * Math.PI) / 16)]);
const closedLines = (corners: readonly Point[]) => corners.map((corner, index) => [corner, corners[(index + 1) % corners.length]!]);

/** pdf.js divides by the size of a mark's ink, so none is quite flat. */
const tilt = 0.01;
const shapes: Record<ShapeName, Shape> = {
  tick: { lines: [[[-5, 0], [-1.5, -4]], [[-1.5, -4], [5.5, 5]]], thickness: 1.6 },
  cross: { lines: [[[-4.5, -4.5], [4.5, 4.5]], [[-4.5, 4.5], [4.5, -4.5]]], thickness: 1.6 },
  dot: { lines: [[[-tilt, -tilt], [tilt, tilt]]], thickness: 6 },
  circle: { lines: [circlePoints], thickness: 1.2 },
  rectangle: { lines: closedLines([[-30, -9], [30, -9], [30, 9], [-30, 9]]), thickness: 1.2 },
  line: { lines: [[[-40, -tilt], [40, tilt]]], thickness: 1.2 },
};

/** What pdf.js leaves round the ink inside a mark's box, in points at its real size. */
const room = 3;

/**
 * A shape's lines and box in the page's own coordinates, upright however the page is turned (90, 180 or 270). One that
 * would hang over the page's edge is moved inside, because pdf.js cuts a mark's box off there.
 */
export function placeShape({ shape, x, y, rotation, page: [left, bottom, right, top] }: {
  shape: ShapeName; x: number; y: number; rotation: number; page: readonly [left: number, bottom: number, right: number, top: number];
}) {
  const { lines, thickness } = shapes[shape];
  const turn = ([right, up]: Point): Point =>
    rotation === 90 ? [-up, right] : rotation === 180 ? [-right, -up] : rotation === 270 ? [up, -right] : [right, up];
  const turned = lines.map((line) => line.map(turn));
  const reach = (side: 0 | 1) => {
    const places = turned.flat().map((point) => point[side]);
    return [Math.min(...places) - thickness / 2 - room, Math.max(...places) + thickness / 2 + room] as const;
  };
  const [[west, east], [south, north]] = [reach(0), reach(1)];
  const [across, up] = [Math.min(right - east, Math.max(left - west, x)), Math.min(top - north, Math.max(bottom - south, y))];
  const points = turned.map((line) => Float32Array.from(line.flatMap((point) => [across + point[0], up + point[1]])));
  return { points, thickness, rect: [across + west, up + south, across + east, up + north] };
}
