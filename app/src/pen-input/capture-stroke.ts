import type { DrawnStroke, StrokePoint } from "../signature/draw.ts";

export type StrokeBrush = Pick<DrawnStroke, "inkColour" | "baseWidthPixels">;

export interface CaptureStrokesOptions {
  surface: HTMLElement;
  brush: () => StrokeBrush;
  onStroke: (stroke: DrawnStroke) => void;
  onError?: (error: PointerCaptureError) => void;
}

export interface StrokeCaptureHandle {
  destroy(): void;
}

export class PointerCaptureError extends Error {
  constructor(cause?: unknown) {
    super("Could not capture pointer input for signing.", cause === undefined ? undefined : { cause });
    this.name = "PointerCaptureError";
  }
}

interface PendingStroke {
  pointerId: number;
  pointerType: string;
  startTimestamp: number;
  inkColour: DrawnStroke["inkColour"];
  baseWidthPixels: number;
  points: StrokePoint[];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "NotFoundError";
}

function toStrokePoint(
  event: PointerEvent,
  bounds: DOMRectReadOnly,
  startTimestamp: number,
  pointerType: string,
): StrokePoint {
  const width = Math.max(0, bounds.width);
  const height = Math.max(0, bounds.height);
  // Mouse pointer events report a synthetic constant pressure rather than real force.
  const pressure = pointerType === "mouse"
    ? null
    : (Number.isFinite(event.pressure) ? event.pressure : null);
  return {
    x: clamp(event.clientX - bounds.left, 0, width),
    y: clamp(event.clientY - bounds.top, 0, height),
    pressure,
    timestampMilliseconds: Math.max(0, event.timeStamp - startTimestamp),
  };
}

/**
 * Captures pointer strokes transiently on a borderless drawing surface.
 * Pointer positions, times and pressure are sensitive signing data, so nothing is
 * retained or logged; callers must consume strokes transiently and offer typing separately.
 */
export function captureStrokes(options: CaptureStrokesOptions): StrokeCaptureHandle {
  const { surface, brush, onStroke, onError } = options;
  const previousTouchAction = surface.style.getPropertyValue("touch-action");
  const previousTouchActionPriority = surface.style.getPropertyPriority("touch-action");
  surface.style.setProperty("touch-action", "none");

  const listeners = new AbortController();
  let activeStroke: PendingStroke | null = null;
  let destroyed = false;

  function releaseHeldCapture(pointerId: number): void {
    try {
      surface.releasePointerCapture(pointerId);
    } catch (error) {
      // Browsers throw NotFoundError if the pointer already ended or the surface detached.
      if (isNotFoundError(error)) return;
      throw error;
    }
  }

  function restoreTouchAction(): void {
    if (previousTouchAction === "") {
      surface.style.removeProperty("touch-action");
    } else {
      surface.style.setProperty("touch-action", previousTouchAction, previousTouchActionPriority);
    }
  }

  function handlePointerDown(event: PointerEvent): void {
    if (activeStroke !== null || !event.isPrimary || event.button !== 0) return;

    try {
      surface.setPointerCapture(event.pointerId);
    } catch (cause) {
      activeStroke = null;
      const error = new PointerCaptureError(cause);
      if (onError) {
        onError(error);
        return;
      }
      throw error;
    }

    try {
      const { inkColour, baseWidthPixels } = brush();
      const bounds = surface.getBoundingClientRect();
      const startTimestamp = event.timeStamp;
      activeStroke = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startTimestamp,
        inkColour,
        baseWidthPixels,
        points: [toStrokePoint(event, bounds, startTimestamp, event.pointerType)],
      };
    } catch (error) {
      activeStroke = null;
      releaseHeldCapture(event.pointerId);
      throw error;
    }
  }

  function handlePointerMove(event: PointerEvent): void {
    if (activeStroke === null || event.pointerId !== activeStroke.pointerId) return;

    const bounds = surface.getBoundingClientRect();
    const coalesced = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    const samples = coalesced.length > 0 ? coalesced : [event];
    for (const sample of samples) {
      activeStroke.points.push(
        toStrokePoint(sample, bounds, activeStroke.startTimestamp, activeStroke.pointerType),
      );
    }
  }

  function handlePointerUp(event: PointerEvent): void {
    if (activeStroke === null || event.pointerId !== activeStroke.pointerId) return;

    // Detach before releasing capture or notifying the caller so re-entrant events cannot redeliver.
    const completed = activeStroke;
    activeStroke = null;

    try {
      const bounds = surface.getBoundingClientRect();
      const upPoint = toStrokePoint(event, bounds, completed.startTimestamp, completed.pointerType);
      const lastPoint = completed.points[completed.points.length - 1];
      if (lastPoint === undefined || upPoint.x !== lastPoint.x || upPoint.y !== lastPoint.y) {
        completed.points.push(upPoint);
      }
    } finally {
      releaseHeldCapture(completed.pointerId);
    }

    onStroke({
      points: completed.points,
      inkColour: completed.inkColour,
      baseWidthPixels: completed.baseWidthPixels,
    });
  }

  function handlePointerCancel(event: PointerEvent): void {
    if (activeStroke === null || event.pointerId !== activeStroke.pointerId) return;
    const pointerId = activeStroke.pointerId;
    activeStroke = null;
    releaseHeldCapture(pointerId);
  }

  function handleLostPointerCapture(event: PointerEvent): void {
    if (activeStroke === null || event.pointerId !== activeStroke.pointerId) return;
    activeStroke = null;
  }

  const listenerOptions = { signal: listeners.signal };
  surface.addEventListener("pointerdown", handlePointerDown, listenerOptions);
  surface.addEventListener("pointermove", handlePointerMove, listenerOptions);
  surface.addEventListener("pointerup", handlePointerUp, listenerOptions);
  surface.addEventListener("pointercancel", handlePointerCancel, listenerOptions);
  surface.addEventListener("lostpointercapture", handleLostPointerCapture, listenerOptions);

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      listeners.abort();
      const pendingPointerId = activeStroke?.pointerId ?? null;
      activeStroke = null;
      try {
        if (pendingPointerId !== null) releaseHeldCapture(pendingPointerId);
      } finally {
        restoreTouchAction();
      }
    },
  };
}
