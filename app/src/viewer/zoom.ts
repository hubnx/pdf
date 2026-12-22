const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** The next larger or smaller of the usual sizes, where 1 is the page's real size. Past the last one the size stays. */
export function stepZoom({ currentScale, direction }: { currentScale: number; direction: "in" | "out" }): number {
  const next = direction === "in" ? steps.find((step) => step > currentScale) : steps.findLast((step) => step < currentScale);
  return next ?? currentScale;
}
