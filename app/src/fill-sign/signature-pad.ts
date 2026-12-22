import { elementMaker } from "../shell/element.ts";
import { drawStrokes } from "../signature/ink.ts";
import type { PenPoint } from "../signature/pen.ts";

export interface SignaturePad {
  element: HTMLCanvasElement;
  getStrokes(): readonly (readonly PenPoint[])[];
  clear(): void;
  setColour(hex: string): void;
}

/** A place to sign with a mouse, a finger or a pen. */
export function makeSignaturePad({ ownerDocument, label, colour, onChange }: {
  ownerDocument: Document;
  label: string;
  colour: string;
  onChange: () => void;
}): SignaturePad {
  const canvas = elementMaker(ownerDocument)("canvas", { class: "signature-pad", role: "img", "aria-label": label });
  let finished: PenPoint[][] = [];
  /** The pointer that is down, with what it has drawn since. */
  let press: { id: number; strokes: PenPoint[][]; isOnPad: boolean } | null = null;
  const strokes = () => [...finished, ...press?.strokes ?? []];
  /** Below 1 once the pad is smaller than what's on it, as after a phone is turned: all of the ink stays in sight. */
  const fit = () => strokes().flat().reduce((scale, { x, y }) => Math.min(scale, canvas.clientWidth / x, canvas.clientHeight / y), 1);

  function draw(): void {
    const { clientWidth, clientHeight } = canvas;
    const sharpness = ownerDocument.defaultView?.devicePixelRatio ?? 1;
    // Setting the size also wipes the canvas.
    canvas.width = Math.round(clientWidth * sharpness);
    canvas.height = Math.round(clientHeight * sharpness);
    const context = canvas.getContext("2d");
    if (!context) return;
    const scale = sharpness * fit();
    context.scale(scale, scale);
    context.fillStyle = colour;
    drawStrokes({ context, strokes: strokes() });
  }
  function addPoints(event: PointerEvent): void {
    if (!press) return;
    const { left, top } = canvas.getBoundingClientRect();
    const scale = fit();
    // A fast pen moves several times between two frames.
    const moves = event.getCoalescedEvents?.() ?? [];
    for (const { clientX, clientY, timeStamp, pressure } of moves.length > 0 ? moves : [event]) {
      const [across, down] = [clientX - left, clientY - top];
      const wasOnPad = press.isOnPad;
      // Nothing shows outside the pad, so nothing is drawn there. Back on it, a new stroke begins.
      press.isOnPad = across >= 0 && down >= 0 && across <= canvas.clientWidth && down <= canvas.clientHeight;
      if (!press.isOnPad) continue;
      if (!wasOnPad) press.strokes.push([]);
      // A mouse and a finger report a made-up pressure.
      press.strokes.at(-1)!.push({ x: across / scale, y: down / scale, time: timeStamp, pressure: event.pointerType === "pen" ? pressure : null });
    }
    draw();
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    // A pen takes over from the hand that rests on the pad. Nothing else takes over while something draws.
    if (press && event.pointerType !== "pen") return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    press = { id: event.pointerId, strokes: [], isOnPad: false };
    addPoints(event);
  });
  canvas.addEventListener("pointermove", (event) => { if (event.pointerId === press?.id) addPoints(event); });
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== press?.id) return;
    // A fast pointer is let go beyond the last place it reported.
    if (event.type === "pointerup") addPoints(event);
    // One that the system takes away, to scroll or for a call, wasn't meant to draw.
    if (event.type !== "pointercancel") finished = strokes();
    press = null;
    draw();
    onChange();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, finish);
  new ResizeObserver(draw).observe(canvas);

  return {
    element: canvas,
    getStrokes: strokes,
    clear() { finished = []; press = null; draw(); onChange(); },
    setColour(hex) { colour = hex; draw(); },
  };
}
