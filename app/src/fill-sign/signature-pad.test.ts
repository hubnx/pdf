// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { makeSignaturePad } from "./signature-pad.ts";

/** A pad of 300 by 190 pixels, unless it's given another size later. */
function openPad() {
  const size = { width: 300, height: 190 };
  const onChange = vi.fn();
  const pad = makeSignaturePad({ ownerDocument: document, label: "Sign here", colour: "#000000", onChange });
  const { element } = pad;
  Object.defineProperties(element, { clientWidth: { get: () => size.width }, clientHeight: { get: () => size.height } });
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => new DOMRect(100, 50, size.width, size.height));
  element.setPointerCapture = vi.fn();
  /** Places count from the pad's top left corner. */
  const send = (type: string, [x, y]: [number, number], more: PointerEventInit = {}) =>
    element.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 100 + x, clientY: 50 + y, ...more }));
  const drawn = () => pad.getStrokes().map((stroke) => stroke.map(({ x, y }) => [x, y]));
  return { pad, size, send, drawn, onChange };
}

test("Rule: a stroke goes on to where the pointer is let go, also when no move said that it got there", () => {
  const { send, drawn, onChange } = openPad();
  send("pointerdown", [10, 10]);
  send("pointerup", [40, 30]);
  expect(drawn()).toEqual([[[10, 10], [40, 30]]]);
  expect(onChange).toHaveBeenCalledTimes(1);
});

test("Rule: what is drawn beyond the pad's edge doesn't show, so it isn't part of the signature", () => {
  const { send, drawn } = openPad();
  send("pointerdown", [10, 10]);
  send("pointermove", [290, 10]);
  send("pointermove", [310, 10]);
  send("pointermove", [290, 200]);
  send("pointermove", [280, 60]);
  send("pointerup", [-5, 60]);
  expect(drawn()).toEqual([[[10, 10], [290, 10]], [[280, 60]]]);
});

test("Rule: all of the ink stays in sight when the pad gets smaller, and new ink lands under the pointer", () => {
  const { size, send, drawn } = openPad();
  send("pointerdown", [280, 100]);
  send("pointerup", [280, 100]);
  // Half as wide, so everything is shown at half its size.
  size.width = 140;
  send("pointerdown", [70, 50]);
  send("pointerup", [140, 60]);
  expect(drawn()[1]).toEqual([[140, 100], [280, 120]]);
  size.width = 300;
  send("pointerdown", [70, 50]);
  send("pointerup", [70, 50]);
  expect(drawn()[2]).toEqual([[70, 50], [70, 50]]);
});

test("Rule: a second finger or a mouse doesn't break into a stroke, but a pen takes over from the hand that rests on the pad", () => {
  const { send, drawn } = openPad();
  const mouse = { pointerId: 2, pointerType: "mouse" };
  const pen = { pointerId: 3, pointerType: "pen", pressure: 0.5 };
  send("pointerdown", [10, 10]);
  send("pointerdown", [90, 90], mouse);
  send("pointermove", [95, 95], mouse);
  send("pointerup", [20, 20]);
  expect(drawn()).toEqual([[[10, 10], [20, 20]]]);

  send("pointerdown", [200, 180]);
  send("pointerdown", [30, 30], pen);
  send("pointermove", [210, 180]);
  send("pointerup", [40, 40], pen);
  expect(drawn()).toEqual([[[10, 10], [20, 20]], [[30, 30], [40, 40]]]);
});

test("Rule: a stroke the system breaks off is taken away whole; one whose end is never told stays, and the pad goes on working", () => {
  const { pad, send, drawn } = openPad();
  send("pointerdown", [10, 10]);
  send("pointermove", [400, 10]);
  send("pointermove", [50, 10]);
  send("pointercancel", [50, 10]);
  expect(drawn()).toEqual([]);
  send("pointerdown", [10, 10]);
  send("lostpointercapture", [10, 10]);
  send("pointerdown", [20, 20], { pointerId: 2 });
  expect(drawn()).toEqual([[[10, 10]], [[20, 20]]]);
  pad.clear();
  send("pointermove", [30, 30], { pointerId: 2 });
  expect(drawn()).toEqual([]);
});
