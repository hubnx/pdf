// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { rasterizeDrawnSignature, type DrawnStroke } from "../signature/draw.ts";
import {
  captureStrokes,
  PointerCaptureError,
  type StrokeBrush,
} from "./capture-stroke.ts";

interface SyntheticPointerOptions {
  pointerId?: number;
  pointerType?: string;
  isPrimary?: boolean;
  button?: number;
  clientX?: number;
  clientY?: number;
  pressure?: number;
  timeStamp: number;
  coalesced?: readonly PointerEvent[];
  omitCoalescedMethod?: boolean;
}

function pointerEvent(type: string, options: SyntheticPointerOptions): PointerEvent {
  const init: PointerEventInit = {
    pointerId: options.pointerId ?? 1,
    pointerType: options.pointerType ?? "mouse",
    isPrimary: options.isPrimary ?? true,
    button: options.button ?? 0,
    clientX: options.clientX ?? 0,
    clientY: options.clientY ?? 0,
    pressure: options.pressure ?? 0,
    bubbles: true,
    cancelable: true,
  };
  const event = new PointerEvent(type, init);
  Object.defineProperty(event, "timeStamp", { value: options.timeStamp, configurable: true });

  // Ensure properties exist even if a DOM implementation omits PointerEvent fields.
  for (const [key, value] of Object.entries(init)) {
    if (key === "bubbles" || key === "cancelable") continue;
    if ((event as unknown as Record<string, unknown>)[key] !== value) {
      Object.defineProperty(event, key, { value, configurable: true });
    }
  }

  if (options.omitCoalescedMethod) {
    Object.defineProperty(event, "getCoalescedEvents", { value: undefined, configurable: true });
  } else if (options.coalesced !== undefined) {
    const samples = [...options.coalesced];
    Object.defineProperty(event, "getCoalescedEvents", {
      value: () => samples,
      configurable: true,
    });
  }
  return event;
}

interface StubSurfaceOptions {
  rect?: { left: number; top: number; width: number; height: number };
  initialTouchAction?: string;
  onSetCapture?: (pointerId: number) => void;
  onReleaseCapture?: (pointerId: number) => void;
}

function createStubSurface(options: StubSurfaceOptions = {}) {
  const rect = options.rect ?? { left: 40, top: 20, width: 200, height: 100 };
  const surface = document.createElement("div");
  if (options.initialTouchAction !== undefined) {
    surface.style.touchAction = options.initialTouchAction;
  }

  const captured = new Set<number>();
  const setPointerCapture = vi.fn((pointerId: number) => {
    options.onSetCapture?.(pointerId);
    captured.add(pointerId);
  });
  const releasePointerCapture = vi.fn((pointerId: number) => {
    options.onReleaseCapture?.(pointerId);
    captured.delete(pointerId);
  });
  const hasPointerCapture = vi.fn((pointerId: number) => captured.has(pointerId));

  surface.getBoundingClientRect = () => ({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    toJSON: () => rect,
  });
  surface.setPointerCapture = setPointerCapture;
  surface.releasePointerCapture = releasePointerCapture;
  surface.hasPointerCapture = hasPointerCapture;

  return { surface, captured, setPointerCapture, releasePointerCapture, hasPointerCapture };
}

const defaultBrush = (): StrokeBrush => ({ inkColour: "black", baseWidthPixels: 4 });

test("a mouse tap produces one point with null pressure and rasterizes to nonempty ink, while right clicks and hover produce nothing", () => {
  const { surface, setPointerCapture, releasePointerCapture } = createStubSurface();
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
  });

  // Hover without pointerdown produces nothing.
  surface.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 50, pressure: 0, timeStamp: 100 }));

  // Right click (button 2) and non-primary pointerdown produce nothing.
  surface.dispatchEvent(pointerEvent("pointerdown", { button: 2, clientX: 70, clientY: 40, pressure: 0.5, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointermove", { button: 2, clientX: 80, clientY: 50, pressure: 0.5, timeStamp: 210 }));
  surface.dispatchEvent(pointerEvent("pointerup", { button: 2, clientX: 80, clientY: 50, pressure: 0, timeStamp: 220 }));
  surface.dispatchEvent(pointerEvent("pointerdown", { isPrimary: false, button: 0, clientX: 75, clientY: 45, timeStamp: 250 }));
  expect(strokes).toHaveLength(0);
  expect(setPointerCapture).not.toHaveBeenCalled();

  // Primary mouse tap at (90, 55) -> (50, 35) relative to rect origin (40, 20).
  surface.dispatchEvent(pointerEvent("pointerdown", {
    pointerId: 3,
    pointerType: "mouse",
    clientX: 90,
    clientY: 55,
    pressure: 0.5,
    timeStamp: 1000,
  }));
  surface.dispatchEvent(pointerEvent("pointerup", {
    pointerId: 3,
    pointerType: "mouse",
    clientX: 90,
    clientY: 55,
    pressure: 0,
    timeStamp: 1030,
  }));

  expect(strokes).toEqual([{
    inkColour: "black",
    baseWidthPixels: 4,
    points: [{ x: 50, y: 35, pressure: null, timestampMilliseconds: 0 }],
  }]);
  expect(setPointerCapture).toHaveBeenCalledTimes(1);
  expect(setPointerCapture).toHaveBeenCalledWith(3);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);
  expect(releasePointerCapture).toHaveBeenCalledWith(3);

  const raster = rasterizeDrawnSignature({ strokes });
  let opaquePixels = 0;
  for (let index = 3; index < raster.pixels.length; index += 4) {
    if (raster.pixels[index]! > 0) opaquePixels++;
  }
  expect(opaquePixels).toBeGreaterThan(0);

  handle.destroy();
});

test("pen pressure and coalesced samples survive in order without a duplicate final point", () => {
  const { surface } = createStubSurface({ rect: { left: 10, top: 20, width: 300, height: 150 } });
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: () => ({ inkColour: "blue", baseWidthPixels: 3 }),
    onStroke: stroke => strokes.push(stroke),
  });

  surface.dispatchEvent(pointerEvent("pointerdown", {
    pointerId: 7,
    pointerType: "pen",
    clientX: 20,
    clientY: 30,
    pressure: 0.25,
    timeStamp: 500,
  }));

  const coalesced = [
    pointerEvent("pointermove", { pointerId: 7, pointerType: "pen", clientX: 30, clientY: 40, pressure: 0.4, timeStamp: 508 }),
    pointerEvent("pointermove", { pointerId: 7, pointerType: "pen", clientX: 45, clientY: 52, pressure: 0.75, timeStamp: 516 }),
    pointerEvent("pointermove", { pointerId: 7, pointerType: "pen", clientX: 60, clientY: 60, pressure: 0.9, timeStamp: 524 }),
  ];
  surface.dispatchEvent(pointerEvent("pointermove", {
    pointerId: 7,
    pointerType: "pen",
    clientX: 60,
    clientY: 60,
    pressure: 0.9,
    timeStamp: 524,
    coalesced,
  }));

  // Empty coalesced list falls back to the move event itself.
  surface.dispatchEvent(pointerEvent("pointermove", {
    pointerId: 7,
    pointerType: "pen",
    clientX: 80,
    clientY: 70,
    pressure: 0.6,
    timeStamp: 540,
    coalesced: [],
  }));

  // Missing getCoalescedEvents also falls back to the move event itself.
  surface.dispatchEvent(pointerEvent("pointermove", {
    pointerId: 7,
    pointerType: "pen",
    clientX: 90,
    clientY: 75,
    pressure: 0.5,
    timeStamp: 552,
    omitCoalescedMethod: true,
  }));

  // Up at the same final position does not append a duplicate point.
  surface.dispatchEvent(pointerEvent("pointerup", {
    pointerId: 7,
    pointerType: "pen",
    clientX: 90,
    clientY: 75,
    pressure: 0,
    timeStamp: 560,
  }));

  expect(strokes).toEqual([{
    inkColour: "blue",
    baseWidthPixels: 3,
    points: [
      { x: 10, y: 10, pressure: 0.25, timestampMilliseconds: 0 },
      { x: 20, y: 20, pressure: 0.4, timestampMilliseconds: 8 },
      { x: 35, y: 32, pressure: 0.75, timestampMilliseconds: 16 },
      { x: 50, y: 40, pressure: 0.9, timestampMilliseconds: 24 },
      { x: 70, y: 50, pressure: 0.6, timestampMilliseconds: 40 },
      { x: 80, y: 55, pressure: 0.5, timestampMilliseconds: 52 },
    ],
  }]);

  // A subsequent stroke whose pointerup moves to a new position includes that up point.
  surface.dispatchEvent(pointerEvent("pointerdown", {
    pointerId: 8,
    pointerType: "pen",
    clientX: 25,
    clientY: 35,
    pressure: 0.5,
    timeStamp: 900,
  }));
  surface.dispatchEvent(pointerEvent("pointerup", {
    pointerId: 8,
    pointerType: "pen",
    clientX: 40,
    clientY: 45,
    pressure: 0.2,
    timeStamp: 915,
  }));

  expect(strokes[1]?.points).toEqual([
    { x: 15, y: 15, pressure: 0.5, timestampMilliseconds: 0 },
    { x: 30, y: 25, pressure: 0.2, timestampMilliseconds: 15 },
  ]);

  handle.destroy();
});

test("a touch dragged outside stays bounded to the surface edges and preserves touch pressure", () => {
  const { surface } = createStubSurface({ rect: { left: 50, top: 30, width: 120, height: 80 } });
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
  });

  surface.dispatchEvent(pointerEvent("pointerdown", {
    pointerId: 11,
    pointerType: "touch",
    clientX: 80,
    clientY: 60,
    pressure: 0.35,
    timeStamp: 200,
  }));
  surface.dispatchEvent(pointerEvent("pointermove", {
    pointerId: 11,
    pointerType: "touch",
    clientX: -40,
    clientY: -10,
    pressure: 0.55,
    timeStamp: 220,
  }));
  surface.dispatchEvent(pointerEvent("pointermove", {
    pointerId: 11,
    pointerType: "touch",
    clientX: 400,
    clientY: 250,
    pressure: 0.8,
    timeStamp: 245,
  }));
  // Releasing further outside still clamps to the same bottom-right corner without duplicating it.
  surface.dispatchEvent(pointerEvent("pointerup", {
    pointerId: 11,
    pointerType: "touch",
    clientX: 500,
    clientY: 300,
    pressure: 0,
    timeStamp: 260,
  }));

  expect(strokes).toEqual([{
    inkColour: "black",
    baseWidthPixels: 4,
    points: [
      { x: 30, y: 30, pressure: 0.35, timestampMilliseconds: 0 },
      { x: 0, y: 0, pressure: 0.55, timestampMilliseconds: 20 },
      { x: 120, y: 80, pressure: 0.8, timestampMilliseconds: 45 },
    ],
  }]);

  handle.destroy();
});

test("changing the brush mid-stroke affects only the next stroke", () => {
  const { surface } = createStubSurface();
  const strokes: DrawnStroke[] = [];
  const currentBrush: StrokeBrush = { inkColour: "black", baseWidthPixels: 3 };
  const brush = vi.fn(() => currentBrush);

  const handle = captureStrokes({
    surface,
    brush,
    onStroke: stroke => strokes.push(stroke),
  });

  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 50, clientY: 30, timeStamp: 100 }));
  expect(brush).toHaveBeenCalledTimes(1);

  // Mutate the brush mid-stroke.
  currentBrush.inkColour = "red";
  currentBrush.baseWidthPixels = 7;

  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 1, clientX: 70, clientY: 40, timeStamp: 110 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 70, clientY: 40, timeStamp: 120 }));

  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 80, clientY: 50, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 80, clientY: 50, timeStamp: 210 }));

  expect(brush).toHaveBeenCalledTimes(2);
  expect(strokes[0]).toMatchObject({ inkColour: "black", baseWidthPixels: 3 });
  expect(strokes[1]).toMatchObject({ inkColour: "red", baseWidthPixels: 7 });

  handle.destroy();
});

test("a second pointer cannot finish or cancel the first", () => {
  const { surface, setPointerCapture, releasePointerCapture } = createStubSurface();
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
  });

  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 60, clientY: 40, pressure: 0.5, timeStamp: 100 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 80, clientY: 50, pressure: 0.5, timeStamp: 110 }));

  // Competing pointer attempts down, move, cancel, lost capture, and up.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, pointerType: "touch", isPrimary: true, clientX: 120, clientY: 60, timeStamp: 115 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, pointerType: "touch", clientX: 130, clientY: 70, timeStamp: 120 }));
  surface.dispatchEvent(pointerEvent("pointercancel", { pointerId: 2, pointerType: "touch", timeStamp: 125 }));
  surface.dispatchEvent(pointerEvent("lostpointercapture", { pointerId: 2, pointerType: "touch", timeStamp: 126 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, pointerType: "touch", clientX: 130, clientY: 70, timeStamp: 130 }));

  expect(strokes).toHaveLength(0);
  expect(setPointerCapture).toHaveBeenCalledTimes(1);
  expect(releasePointerCapture).not.toHaveBeenCalled();

  // First pointer finishes cleanly with only its own samples.
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, pointerType: "touch", clientX: 90, clientY: 55, pressure: 0.4, timeStamp: 140 }));

  expect(strokes).toHaveLength(1);
  expect(strokes[0]?.points).toEqual([
    { x: 20, y: 20, pressure: 0.5, timestampMilliseconds: 0 },
    { x: 40, y: 30, pressure: 0.5, timestampMilliseconds: 10 },
    { x: 50, y: 35, pressure: 0.4, timestampMilliseconds: 40 },
  ]);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);
  expect(releasePointerCapture).toHaveBeenCalledWith(1);

  handle.destroy();
});

test("cancellation and lost capture discard the partial line, while normal up followed by lost capture delivers once", () => {
  const { surface, releasePointerCapture } = createStubSurface();
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
  });

  // pointercancel discards the unfinished stroke and releases capture.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 50, clientY: 30, timeStamp: 100 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 1, clientX: 70, clientY: 40, timeStamp: 110 }));
  surface.dispatchEvent(pointerEvent("pointercancel", { pointerId: 1, timeStamp: 120 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 70, clientY: 40, timeStamp: 130 }));
  expect(strokes).toHaveLength(0);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);
  expect(releasePointerCapture).toHaveBeenCalledWith(1);

  // lostpointercapture discards the unfinished stroke without trying to re-release capture.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, clientX: 55, clientY: 35, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, clientX: 75, clientY: 45, timeStamp: 210 }));
  surface.dispatchEvent(pointerEvent("lostpointercapture", { pointerId: 2, timeStamp: 220 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 75, clientY: 45, timeStamp: 230 }));
  expect(strokes).toHaveLength(0);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);

  // Normal up followed by lostpointercapture delivers exactly once.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 3, clientX: 60, clientY: 40, timeStamp: 300 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 3, clientX: 80, clientY: 50, timeStamp: 310 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 3, clientX: 80, clientY: 50, timeStamp: 320 }));
  surface.dispatchEvent(pointerEvent("lostpointercapture", { pointerId: 3, timeStamp: 321 }));
  expect(strokes).toHaveLength(1);
  expect(releasePointerCapture).toHaveBeenCalledTimes(2);
  expect(releasePointerCapture).toHaveBeenLastCalledWith(3);

  handle.destroy();
});

test("detaching before delivery keeps re-entrant capture release or destroy from redelivering", () => {
  let synchronousLostCapture = false;
  const { surface, releasePointerCapture } = createStubSurface({
    onReleaseCapture: (pointerId) => {
      if (synchronousLostCapture) {
        surface.dispatchEvent(pointerEvent("lostpointercapture", { pointerId, timeStamp: 150 }));
      }
    },
  });
  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: (stroke) => {
      strokes.push(stroke);
      handle.destroy();
    },
  });

  synchronousLostCapture = true;
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 4, clientX: 50, clientY: 30, timeStamp: 100 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 4, clientX: 60, clientY: 40, timeStamp: 140 }));

  expect(strokes).toHaveLength(1);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);
});

test("capture failure surfaces PointerCaptureError, restores idle state, and permits a retry", () => {
  const originalCause = new DOMException("Pointer is not active.", "NotFoundError");
  let failNextCapture = true;
  const { surface, releasePointerCapture } = createStubSurface({
    onSetCapture: () => {
      if (failNextCapture) {
        failNextCapture = false;
        throw originalCause;
      }
    },
  });

  const strokes: DrawnStroke[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
  });

  // First down fails capture -> throws PointerCaptureError and leaves capture idle.
  let thrown: unknown;
  try {
    surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 50, clientY: 30, timeStamp: 100 }));
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(PointerCaptureError);
  expect((thrown as PointerCaptureError).name).toBe("PointerCaptureError");
  expect((thrown as PointerCaptureError).cause).toBe(originalCause);

  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 1, clientX: 80, clientY: 50, timeStamp: 110 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 80, clientY: 50, timeStamp: 120 }));
  expect(strokes).toHaveLength(0);
  expect(releasePointerCapture).not.toHaveBeenCalled();

  // Retry succeeds cleanly.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, clientX: 60, clientY: 40, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 60, clientY: 40, timeStamp: 215 }));

  expect(strokes).toEqual([{
    inkColour: "black",
    baseWidthPixels: 4,
    points: [{ x: 20, y: 20, pressure: null, timestampMilliseconds: 0 }],
  }]);

  handle.destroy();
});

test("capture failure can also be received through onError without preventing a retry", () => {
  let failNextCapture = true;
  const { surface } = createStubSurface({
    onSetCapture: () => {
      if (failNextCapture) {
        failNextCapture = false;
        throw new Error("capture unavailable");
      }
    },
  });

  const strokes: DrawnStroke[] = [];
  const errors: PointerCaptureError[] = [];
  const handle = captureStrokes({
    surface,
    brush: defaultBrush,
    onStroke: stroke => strokes.push(stroke),
    onError: error => errors.push(error),
  });

  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 50, clientY: 30, timeStamp: 100 }));
  expect(errors).toHaveLength(1);
  expect(errors[0]).toBeInstanceOf(PointerCaptureError);

  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, clientX: 65, clientY: 45, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 65, clientY: 45, timeStamp: 210 }));
  expect(strokes).toHaveLength(1);

  handle.destroy();
});

test("destroying twice restores styles, releases capture, discards unfinished strokes, and leaves later events inert", () => {
  const { surface, captured, setPointerCapture, releasePointerCapture } = createStubSurface({
    initialTouchAction: "pan-y",
  });
  const strokes: DrawnStroke[] = [];
  const brush = vi.fn(defaultBrush);

  const handle = captureStrokes({
    surface,
    brush,
    onStroke: stroke => strokes.push(stroke),
  });
  expect(surface.style.touchAction).toBe("none");

  // Begin an unfinished stroke so capture is held during teardown.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 9, clientX: 60, clientY: 40, timeStamp: 100 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 9, clientX: 90, clientY: 60, timeStamp: 120 }));
  expect(captured.has(9)).toBe(true);

  handle.destroy();
  expect(surface.style.touchAction).toBe("pan-y");
  expect(captured.has(9)).toBe(false);
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);
  expect(releasePointerCapture).toHaveBeenCalledWith(9);
  expect(strokes).toHaveLength(0);

  // Calling destroy a second time is a no-op and does not clobber styles changed afterwards.
  surface.style.touchAction = "manipulation";
  handle.destroy();
  expect(surface.style.touchAction).toBe("manipulation");
  expect(releasePointerCapture).toHaveBeenCalledTimes(1);

  // Subsequent events are completely inert.
  surface.dispatchEvent(pointerEvent("pointerdown", { pointerId: 10, clientX: 70, clientY: 50, timeStamp: 200 }));
  surface.dispatchEvent(pointerEvent("pointermove", { pointerId: 10, clientX: 90, clientY: 60, timeStamp: 210 }));
  surface.dispatchEvent(pointerEvent("pointerup", { pointerId: 10, clientX: 90, clientY: 60, timeStamp: 220 }));
  expect(setPointerCapture).toHaveBeenCalledTimes(1);
  expect(brush).toHaveBeenCalledTimes(1);
  expect(strokes).toHaveLength(0);

  // When touch-action was unset initially, destroy removes the inline property cleanly.
  const bare = createStubSurface();
  const bareHandle = captureStrokes({ surface: bare.surface, brush: defaultBrush, onStroke: () => {} });
  expect(bare.surface.style.touchAction).toBe("none");
  bareHandle.destroy();
  expect(bare.surface.style.getPropertyValue("touch-action")).toBe("");
});
