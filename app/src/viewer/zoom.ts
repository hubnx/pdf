export const MIN_ZOOM_SCALE = 0.25;
export const MAX_ZOOM_SCALE = 4;
export const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

export type ZoomMode = "custom" | "fit-width" | "fit-page";
export type PageRotation = 0 | 90 | 180 | 270;

export function clampZoomScale(scale: number): number {
  if (!(scale > 0)) throw new RangeError("Zoom scale must be positive.");
  return Math.min(MAX_ZOOM_SCALE, Math.max(MIN_ZOOM_SCALE, scale));
}

export function computeFitScale({
  mode, pageWidth, pageHeight, viewportWidth, viewportHeight, paddingPixels = 0,
}: {
  mode: Exclude<ZoomMode, "custom">;
  pageWidth: number;
  pageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  paddingPixels?: number;
}): number {
  if (Math.min(pageWidth, pageHeight, viewportWidth, viewportHeight) <= 0) {
    throw new RangeError("Page and viewport dimensions must be positive.");
  }
  const widthScale = (viewportWidth - 2 * paddingPixels) / pageWidth;
  const heightScale = (viewportHeight - 2 * paddingPixels) / pageHeight;
  const scale = mode === "fit-width" ? widthScale : Math.min(widthScale, heightScale);
  return scale <= 0 ? MIN_ZOOM_SCALE : clampZoomScale(scale);
}

export function stepZoom({ currentScale, direction }: {
  currentScale: number;
  direction: "in" | "out";
}): number {
  const scale = clampZoomScale(currentScale);
  return direction === "in"
    ? ZOOM_PRESETS.find(preset => preset > scale) ?? MAX_ZOOM_SCALE
    : ZOOM_PRESETS.findLast(preset => preset < scale) ?? MIN_ZOOM_SCALE;
}

export function rotateClockwise(rotation: PageRotation): PageRotation {
  return ((rotation + 90) % 360) as PageRotation;
}

export function rotateCounterClockwise(rotation: PageRotation): PageRotation {
  return ((rotation + 270) % 360) as PageRotation;
}
