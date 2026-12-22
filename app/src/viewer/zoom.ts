const smallest = 0.25;
const steps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** The next larger or smaller of the usual sizes, where 1 is the page's real size. */
export function stepZoom({ currentScale, direction }: { currentScale: number; direction: "in" | "out" }): number {
  return direction === "in"
    ? steps.find((step) => step > currentScale) ?? steps.at(-1)!
    : steps.findLast((step) => step < currentScale) ?? smallest;
}
