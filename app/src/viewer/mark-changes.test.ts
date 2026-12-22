// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { openPages, press, settled, text, tick } from "./marks-fixture.ts";
import type { NewMark } from "./marks.ts";

const shape = (name: "line" | "dot" | "tick"): NewMark => ({ kind: "shape", shape: name, colour: "#cc0000" });
interface Placed { serialize(isForCopying: true): { rect: number[]; paths: { points: number[][] } } }
/** The box a mark is saved with, and how far its ink reaches in it, both in points. */
function boxesOf(mark: Placed) {
  const { rect, paths: { points } } = mark.serialize(true);
  const [across, up] = [0, 1].map((side) => points.flatMap((line) => line.filter((_, index) => index % 2 === side))) as [number[], number[]];
  return { rect, ink: [Math.min(...across), Math.min(...up), Math.max(...across), Math.max(...up)] };
}
const handlesOf = (mark: { div: HTMLElement }) => [...mark.div.querySelectorAll(".resizer")].map((handle) => handle.classList[1]);
const sizeOf = ([left, bottom, right, top]: number[]) => [right! - left!, top! - bottom!] as const;

test("Rule: a line gets longer by its ends and stays a line inside its box, on every page and at every zoom", async () => {
  // As large as a building plan: pdf.js rounds to a ten-thousandth of a page, which is a third of a point here.
  const plan = "/MediaBox [10 20 2602 3476]";
  for (const more of [plan, `${plan} /Rotate 90`, `${plan} /Rotate 180`, `${plan} /Rotate 270`]) for (const scale of [0.3, 1.5, 4]) {
    const { marks, manager, eventBus, draw } = await openPages(more);
    await draw();
    eventBus.dispatch("scalechanging", { scale });
    await marks.addInView(shape("line"));
    const line = () => [...manager.getEditors(0)][0];
    const before = boxesOf(line()).ink;
    const [along, across] = more.endsWith("90") || more.endsWith("270") ? ([1, 0] as const) : ([0, 1] as const);
    press("Enter");
    // pdf.js takes these keys for the page's own directions, not the screen's.
    for (let times = 0; times < 3; times += 1) press(along === 1 ? "ArrowUp" : "ArrowLeft", { ctrlKey: true });
    press("Escape");
    const { rect, ink } = boxesOf(line());
    // Each press moves the end by ten pixels, as many as the page has room for.
    const longer = Math.abs(sizeOf(ink)[along] - sizeOf(before)[along]);
    expect(longer, `${more} ${scale}`).toBeGreaterThan(5);
    expect(sizeOf(ink)[across], `${more} ${scale}`).toBeLessThan(0.1);
    for (const side of [0, 1]) {
      expect(ink[side]! - rect[side]!, `${more} ${scale}`).toBeCloseTo(0.6, 1);
      expect(rect[side + 2]! - ink[side + 2]!, `${more} ${scale}`).toBeCloseTo(0.6, 1);
    }
    await settled();
    await marks.undo();
    boxesOf(line()).ink.forEach((side, index) => expect(side, `${more} ${scale}`).toBeCloseTo(before[index]!, 1));
    await marks.redo();
    expect(handlesOf(line())).toEqual(["middleRight", "middleLeft"]);
  }
});

test("Rule: a line made as short as it gets is still a line inside its box, and gets longer again", async () => {
  // On these pages pdf.js rounds the height of a line to about its thickness, or below it.
  for (const size of ["595 842", "612 792", "800 800", "1000 1000"]) {
    const { marks, manager, draw } = await openPages(`/MediaBox [0 0 ${size}]`);
    await draw();
    await marks.addInView(shape("line"));
    const [line] = manager.getEditors(0);
    /** Each number is so many big steps to the left with the line's right end. */
    for (const [steps, length] of [[[40], 6], [[-3], 21], [[40, -3], 21]] as const) {
      press("Enter");
      for (const step of steps) for (let times = 0; times < Math.abs(step); times += 1) press(step > 0 ? "ArrowLeft" : "ArrowRight", { ctrlKey: true });
      press("Escape");
      const { rect, ink } = boxesOf(line);
      const about = `${size} ${steps}`;
      expect(Math.abs(sizeOf(rect)[0] - length), about).toBeLessThan(0.3);
      expect(sizeOf(ink)[1], about).toBeLessThan(0.1);
      for (const side of [0, 1]) {
        expect(ink[side]! - rect[side]!, about).toBeCloseTo(0.6, 1);
        expect(rect[side + 2]! - ink[side + 2]!, about).toBeCloseTo(0.6, 1);
      }
      expect(line.isResizable, about).toBe(true);
    }
  }
});

test("Rule: a handle sizes its mark with Shift, Ctrl or Cmd held too, and that mark alone is selected then", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(shape("line"));
  await marks.addInView(shape("tick"));
  const [line, mark] = manager.getEditors(0);
  for (const key of ["shiftKey", "ctrlKey", "metaKey"]) {
    const [width] = sizeOf(boxesOf(mark).rect);
    manager.selectAll();
    const press = { bubbles: true, cancelable: true, pointerId: 1, [key]: true };
    mark.div.querySelector(".resizer.bottomRight")!.dispatchEvent(new PointerEvent("pointerdown", press));
    window.dispatchEvent(new PointerEvent("pointermove", { ...press, screenX: 20, screenY: 20 }));
    window.dispatchEvent(new PointerEvent("pointerup", press));
    expect([line.isSelected, mark.isSelected], key).toEqual([false, true]);
    expect(sizeOf(boxesOf(mark).rect)[0], key).toBeGreaterThan(width + 3);
  }
});

test("Rule: Select all on a page with one mark leaves the keyboard on it, ready for its keys", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(shape("tick"));
  const [mark] = manager.getEditors(0);
  press("a", { ctrlKey: true });
  expect([mark.isSelected, document.activeElement]).toEqual([true, mark.div]);
  press("Enter");
  expect(document.activeElement!.classList.contains("resizer")).toBe(true);
});

test("Rule: a dot keeps its size", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(shape("dot"));
  const [dot] = manager.getEditors(0);
  expect(handlesOf(dot)).toEqual([]);
  // pdf.js looks for the handles of a mark it takes for one that can be sized, and stops with an error when there are none.
  expect(dot.isResizable).toBe(false);
});

test("Rule: a tick grows bit by bit from its own size, also when it's small on the screen, and gets no smaller than two points", async () => {
  for (const scale of [0.3, 1.5]) {
    const { marks, manager, eventBus, draw } = await openPages();
    await draw();
    eventBus.dispatch("scalechanging", { scale });
    await marks.addInView(shape("tick"));
    const [mark] = manager.getEditors(0);
    const [width] = sizeOf(boxesOf(mark).rect);
    press("Enter");
    // From the upper left corner.
    press("ArrowLeft");
    const step = sizeOf(boxesOf(mark).rect)[0] - width;
    expect(step).toBeGreaterThan(0.05);
    expect(step).toBeLessThan(3);
    for (let times = 0; times < 40; times += 1) press("ArrowRight");
    press("Escape");
    const { rect, ink } = boxesOf(mark);
    for (const side of sizeOf(rect)) expect(side).toBeCloseTo(2, 0);
    expect(ink[0]! >= rect[0]! && ink[1]! >= rect[1]! && ink[2]! <= rect[2]! && ink[3]! <= rect[3]!).toBe(true);
    manager.unselectAll();
    manager.setSelected(mark);
    expect(handlesOf(mark)).toHaveLength(4);
  }
});

test("Rule: a signature that is lower than the smallest size doesn't jump to it, and grows bit by bit", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  const low = [new Float32Array([0, 0, 60, 0, 60, 1, 0, 1, 0, 0])];
  await marks.addInView({ kind: "ink", ink: { edges: low, width: 60, height: 1 }, height: 1, colour: "#000000", description: "Signature" });
  const [mark] = manager.getEditors(0);
  const width = () => sizeOf(boxesOf(mark).rect)[0];
  mark.div.focus();
  press("Enter");
  for (const [key, larger] of [["ArrowRight", 0], ["ArrowLeft", 0.5]] as const) {
    press(key);
    expect(width(), key).toBeCloseTo(60 + larger, 0);
  }
});

test("Rule: words pasted into a text box are typed in, line by line and without their looks", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(text);
  const [box] = manager.getEditors(0);
  const typed: unknown[] = [];
  document.execCommand = (command, _, words) => { typed.push(words ?? command); return true; };
  const clipboardData = { types: ["text/html", "text/plain"], getData: (type: string) => (type === "text/plain" ? "12 Elm St\tApt 4\r\n\nSpringfield" : "<b>12 Elm St</b>") };
  const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData });
  box.editorDiv.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(typed).toEqual(["12 Elm St Apt 4", "insertParagraph", "insertParagraph", "Springfield"]);
});

test("Rule: the marks of a page can be selected, copied, pasted, cut and brought back together, and no others", async () => {
  const { marks, manager, viewer, eventBus, draw, saved } = await openPages();
  await draw();
  await marks.addInView(tick);
  viewer.currentPageNumber = 2;
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  const selected = () => [0, 1].map((page) => [...manager.getEditors(page)].map(({ isSelected }) => isSelected));
  // The page on screen still has to be drawn.
  press("a", { ctrlKey: true });
  expect(selected()).toEqual([[true], []]);
  const { div } = await draw(2);
  await marks.addInView(tick);
  await marks.addInView(tick);
  press("a", { ctrlKey: true });
  expect(selected()).toEqual([[false], [true, true]]);
  expect(document.activeElement).toBe(div);

  const clipboard = new Map<string, string>();
  const clipboardData = { types: ["application/pdfjs"], items: [], setData: (type: string, words: string) => clipboard.set(type, words), getData: (type: string) => clipboard.get(type) ?? "" };
  // A browser sends them to where the text cursor was last, here on one of the marks.
  const send = (name: "copy" | "cut" | "paste") => { [...manager.getEditors(1)][0].div.dispatchEvent(Object.assign(new Event(name, { bubbles: true, cancelable: true }), { clipboardData })); };
  send("copy");
  // Copies are often pasted from somewhere else on the page.
  (document.activeElement as HTMLElement).blur();
  send("paste");
  await vi.waitFor(() => expect(document.activeElement).toBe(div));
  expect(selected()).toEqual([[false], [false, false, true, true]]);
  send("cut");
  expect(saved()).toHaveLength(3);
  await settled();
  // Nothing is selected now, and the page has the keyboard: its keys are the browser's.
  div.focus();
  expect(press(" ")).toBe(true);
  await marks.undo();
  expect(selected()).toEqual([[false], [false, false, true, true]]);
  expect(document.activeElement).toBe(div);
  press("Delete");
  expect(saved()).toHaveLength(3);
});
