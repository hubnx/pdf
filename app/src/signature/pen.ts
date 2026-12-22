/** Where a pen was, in pixels, and when, in milliseconds. Pressure runs from 0 to 1; a mouse or a finger has none. */
export interface PenPoint { x: number; y: number; time: number; pressure: number | null }
export interface Dab { x: number; y: number; radius: number }

/** The radius of a calm stroke, in pixels. */
const nib = 2;
const dabGap = 0.5;

/** Harder is wider. Without pressure, slower is wider, which is how ink from a real pen looks. */
function radiusOf(point: PenPoint, previous: PenPoint | undefined): number {
  if (point.pressure !== null) return nib * (0.4 + 1.2 * point.pressure);
  if (!previous) return nib;
  const speed = Math.hypot(point.x - previous.x, point.y - previous.y) / Math.max(1, point.time - previous.time);
  return nib * Math.min(1.3, Math.max(0.5, 1.5 / (1 + 0.9 * speed)));
}

/** A stroke as round dabs, so close together that they make one line, curving smoothly through the pen's points. */
export function strokeDabs(points: readonly PenPoint[]): Dab[] {
  const [first] = points;
  if (!first) return [];
  const nodes: Dab[] = [];
  points.forEach((point, index) => {
    const wanted = radiusOf(point, points[index - 1]);
    const before = nodes[index - 1];
    nodes.push({ x: point.x, y: point.y, radius: before ? before.radius * 0.6 + wanted * 0.4 : wanted });
  });
  const middle = (one: Dab, other: Dab): Dab => ({ x: (one.x + other.x) / 2, y: (one.y + other.y) / 2, radius: (one.radius + other.radius) / 2 });

  const dabs: Dab[] = [nodes[0]!];
  let from = nodes[0]!;
  // Each point pulls the line towards itself; the line passes halfway between it and the next. The last one ends it.
  for (let index = 1; index < nodes.length; index++) {
    const pull = nodes[index]!;
    const to = index === nodes.length - 1 ? pull : middle(pull, nodes[index + 1]!);
    // A pen pressed harder where it stands still leaves a wider dot.
    const count = Math.max(1, Math.ceil((Math.hypot(pull.x - from.x, pull.y - from.y) + Math.hypot(to.x - pull.x, to.y - pull.y)) / dabGap));
    for (let step = 1; step <= count; step++) {
      const share = step / count;
      const [start, bend, end] = [(1 - share) ** 2, 2 * share * (1 - share), share ** 2];
      dabs.push({
        x: start * from.x + bend * pull.x + end * to.x,
        y: start * from.y + bend * pull.y + end * to.y,
        radius: start * from.radius + bend * pull.radius + end * to.radius,
      });
    }
    from = to;
  }
  return dabs;
}
