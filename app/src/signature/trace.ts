/** Ink as the edges of its strokes, in a box that starts at (0, 0). The edge of a hole runs the other way round. */
export interface Ink { edges: readonly Float32Array[]; width: number; height: number }

/** No ink is wider or taller, in pixels. The canvases of older browsers end at 32,767. */
export const longestInkSide = 32_000;

type Point = readonly [x: number, y: number];

const half = 127.5;
// The four sides of a cell between four pixel centres.
const [top, right, bottom, left] = [0, 1, 2, 3];
// Where the edge enters and leaves a cell, by which corners hold ink (top left 8, top right 4, bottom right 2, bottom
// left 1). Ink is always on the same hand, so each crossing between two cells ends one step and starts the next.
const steps: readonly (readonly (readonly [number, number])[])[] = [
  [], [[left, bottom]], [[bottom, right]], [[left, right]],
  [[right, top]], [[right, top], [left, bottom]], [[bottom, top]], [[left, top]],
  [[top, left]], [[top, bottom]], [[top, left], [bottom, right]], [[top, right]],
  [[right, left]], [[right, bottom]], [[bottom, left]], [],
];
/** How far a simpler edge may lie from the true one, and how far apart its points may be, in pixels. */
const tolerance = 0.35;
const longestGap = 8;
/** An edge is simplified this many points at a time. */
const stretch = 64;

function areaOf(loop: readonly Point[]): number {
  let sum = 0;
  loop.forEach(([x, y], index) => { const [nextX, nextY] = loop[(index + 1) % loop.length]!; sum += x * nextY - nextX * y; });
  return Math.abs(sum) / 2;
}

/** Keeps the points between `first` and `last` that a straight line would miss (Douglas and Peucker's method). */
function keepCorners(loop: readonly Point[], first: number, last: number, kept: Point[]): void {
  const [startX, startY] = loop[first]!;
  const [endX, endY] = loop[last % loop.length]!;
  const [across, down] = [endX - startX, endY - startY];
  const squared = across ** 2 + down ** 2;
  let farthest = first;
  let distance = tolerance;
  for (let index = first + 1; index < last; index++) {
    const [x, y] = loop[index]!;
    // From the line's nearest point, which is one of its ends for a stroke's tip that lies beyond it.
    const along = squared === 0 ? 0 : Math.min(1, Math.max(0, ((x - startX) * across + (y - startY) * down) / squared));
    const away = Math.hypot(x - startX - along * across, y - startY - along * down);
    if (away > distance) { farthest = index; distance = away; }
  }
  if (farthest === first) { kept.push(loop[first]!); return; }
  keepCorners(loop, first, farthest, kept);
  keepCorners(loop, farthest, last, kept);
}

/** Fewer points, but none far apart: whoever draws the edge rounds it at each point, by an eighth of the gap beside it. */
function simplify(loop: readonly Point[]): readonly Point[] {
  const corners: Point[] = [];
  // A short stretch at a time, so a ragged edge of any length takes a moment.
  for (let first = 0; first < loop.length; first += stretch) keepCorners(loop, first, Math.min(loop.length, first + stretch), corners);
  // The two sides of a hairline are closer than the tolerance, so a simpler edge could join them.
  if (areaOf(corners) < areaOf(loop) * 0.9) return loop;
  return corners.flatMap(([x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length]!;
    const parts = Math.ceil(Math.hypot(nextX - x, nextY - y) / longestGap) || 1;
    return Array.from({ length: parts }, (_, part): Point => [x + ((nextX - x) * part) / parts, y + ((nextY - y) * part) / parts]);
  });
}

/**
 * Finds the edges of the ink in a picture, from how much of each pixel it covers (0 to 255). The edges lie between the
 * pixels, so they stay sharp at any size. Answers null when there is no ink.
 */
export function traceInk({ coverage, width, height, smallest = 1 }: {
  coverage: ArrayLike<number>;
  width: number;
  height: number;
  /** Specks of ink, and pinholes in it, with a smaller area than this are left out. */
  smallest?: number;
}): Ink | null {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : coverage[y * width + x]!);
  // A crossing is on the line from one pixel centre to the next on its right (even numbers) or below it (odd ones).
  const stride = width + 2;
  const crossing = (x: number, y: number, side: number) => {
    const pixel = 2 * ((y + 1 + (side === bottom ? 1 : 0)) * stride + x + 1 + (side === right ? 1 : 0));
    return side === top || side === bottom ? pixel : pixel + 1;
  };
  const next = new Map<number, number>();
  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const inked = (at(x, y) > half ? 8 : 0) + (at(x + 1, y) > half ? 4 : 0) + (at(x + 1, y + 1) > half ? 2 : 0) + (at(x, y + 1) > half ? 1 : 0);
      for (const [from, to] of steps[inked]!) next.set(crossing(x, y, from), crossing(x, y, to));
    }
  }
  function pointAt(id: number): Point {
    const pixel = id >> 1;
    const x = (pixel % stride) - 1;
    const y = Math.floor(pixel / stride) - 1;
    const here = at(x, y);
    const share = (there: number) => (half - here) / (there - here);
    return id % 2 === 0 ? [x + share(at(x + 1, y)), y] : [x, y + share(at(x, y + 1))];
  }

  const loops: (readonly Point[])[] = [];
  for (const start of next.keys()) {
    const loop: Point[] = [];
    for (let id: number | undefined = start; id !== undefined;) {
      const following: number | undefined = next.get(id);
      if (following !== undefined) loop.push(pointAt(id));
      next.delete(id);
      id = following;
    }
    if (areaOf(loop) >= smallest) loops.push(simplify(loop));
  }
  if (loops.length === 0) return null;

  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of loops.flat()) {
    [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
  }
  const edges = loops.map((loop) => {
    const [first, second] = [loop[0]!, loop[1]!];
    // Starting halfway along the first side and ending there lets the rounded edge close on itself.
    const closed: Point[] = [[(first[0] + second[0]) / 2, (first[1] + second[1]) / 2], ...loop.slice(1), first, second];
    return Float32Array.from(closed.flatMap(([x, y]) => [x - minX, y - minY]));
  });
  return { edges, width: maxX - minX, height: maxY - minY };
}

/** The ink as an SVG path, for a preview or a canvas. Fill it with the `nonzero` rule, the default. */
export function inkPath({ edges }: Ink): string {
  const number = (value: number) => String(Math.round(value * 10) / 10);
  return edges.map((points) => {
    const parts = [`M${number(points[0]!)} ${number(points[1]!)}`];
    for (let index = 2; index < points.length - 2; index += 2) {
      const [x, y, nextX, nextY] = points.subarray(index, index + 4) as unknown as [number, number, number, number];
      parts.push(`Q${number(x)} ${number(y)} ${number((x + nextX) / 2)} ${number((y + nextY) / 2)}`);
    }
    return `${parts.join("")}Z`;
  }).join("");
}
