// @vitest-environment happy-dom
import { AnnotationEditorType } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test, vi } from "vitest";
import { measureLetters, openPages, press, settled, signature, text, tick } from "./marks-fixture.ts";
import { placeCopies } from "./pasted-marks.ts";

// The room round typed words that pdf.js's own styles give them.
document.documentElement.style.setProperty("--freetext-padding", "2px");

interface Copy { annotationType: number; rect: number[]; thickness?: number; fontSize?: number; paths?: { lines: number[][]; points: number[][] } }

/** On the first page a word, a tick on the one side of it and a signature on the other. Both pages are on screen. */
async function openWithMarks(more = "") {
  const pages = await openPages(more);
  const { marks, manager, draw } = pages;
  await draw();
  await draw(2);
  measureLetters();
  for (const mark of [tick, signature]) await marks.addInView(mark);
  (document.activeElement as HTMLElement).blur();
  await marks.addInView(text);
  await settled();
  const [first, second, box] = manager.getEditors(0);
  box.editorDiv.textContent = "Ada";
  manager.commitOrRemove();
  await settled();
  first.translateInPage(-30, -30);
  second.translateInPage(30, 30);
  for (const mark of [first, second]) mark.translationDone();
  const copies = () => [...manager.getEditors(0)].map((mark) => mark.serialize(true) as Copy);
  return { ...pages, copies };
}

const anyEvent = { bubbles: true, cancelable: true };
/** As a browser sends it: to the field that has the keyboard, else to where the text cursor was last. */
function paste(copies: object[] | string, { type = "application/pdfjs", field }: { type?: string; field?: HTMLElement } = {}): void {
  const items = [{ type: "image/png", getAsFile: () => new File([], "photo.png", { type: "image/png" }) }];
  const getData = (asked: string) => (asked !== type ? "" : typeof copies === "string" ? copies : JSON.stringify(copies));
  field?.focus();
  (field ?? document.body).dispatchEvent(Object.assign(new Event("paste", anyEvent), { clipboardData: { types: [type], items, getData } }));
  field?.blur();
}

const near = (sides: readonly number[]) => sides.map((side) => expect.closeTo(side, 1));
const moved = (after: Copy[], before: Copy[]) => after.map(({ rect }, index) => rect.map((side, place) => side - before[index]!.rect[place]!));

test("Rule: marks pasted together stay together, beside the ones they were copied from and beside the copies before", async () => {
  for (const more of ["", "/Rotate 90", "/Rotate 180", "/Rotate 270"]) {
    const { manager, copies, saved } = await openWithMarks(more);
    const before = copies();
    const earlier = [[0, 0, 0, 0]];
    for (const times of [1, 2]) {
      paste(before);
      await vi.waitFor(() => expect(saved()).toHaveLength(3 * (times + 1)));
      const steps = moved(saved().slice(-3), before);
      const [step] = steps as [number[]];
      expect(steps, more).toEqual([near(step), near(step), near(step)]);
      expect(Math.max(...step.map(Math.abs)), more).toBeLessThan(12 * times + 0.1);
      for (const other of earlier) expect(Math.max(...step.map((side, index) => Math.abs(side - other[index]!))), more).toBeGreaterThan(5);
      earlier.push(step);
      for (const { x, y, div } of manager.getEditors(0)) {
        const shown = [div.style.left, div.style.top].map((share) => parseFloat(share) / 100);
        expect(shown, more).toEqual([expect.closeTo(x), expect.closeTo(y)]);
      }
    }
  }
});

test("Rule: in the lower right corner of the page copies go to the left and up, and with no room at all they stay on top", async () => {
  const { manager, copies, saved } = await openWithMarks();
  manager.selectAll();
  manager.setUpDragSession();
  manager.dragSelectedEditors(5_000, 5_000);
  manager.endDragSession();
  // pdf.js writes typed words two points beside their box.
  const before = copies().slice(0, 2);
  expect(before.map(({ rect: [, , right] }) => right)).toEqual(near([210, 210]));
  // Of all of them only the signature is still there.
  const [first, , box] = manager.getEditors(0);
  manager.setSelected(first);
  manager.toggleSelected(box);
  manager.delete();
  paste(before);
  await vi.waitFor(() => expect(saved()).toHaveLength(3));
  expect(moved(saved().slice(1), before)).toEqual(before.map(() => near([-12, 12, -12, 12])));

  const page = { pageWidth: 200, pageHeight: 400, pageX: 10, pageY: 20 };
  const whole = { annotationType: AnnotationEditorType.INK, pageIndex: 0, color: [0, 0, 0], rect: [10, 20, 210, 420] };
  expect(placeCopies([whole], page, [whole.rect])).toEqual([whole]);
  // Only the last of them is still there.
  const [one, other] = [[50, 60, 60, 70], [90, 100, 100, 110]].map((rect) => ({ ...whole, rect }));
  expect(placeCopies([one!, other!], page, [other!.rect]).map(({ rect }) => rect)).toEqual([[62, 48, 72, 58], [102, 88, 112, 98]]);
});

test("Rule: a mark that is pasted again and again never lies on an earlier copy, wherever on the page it was copied", () => {
  const page = { pageWidth: 200, pageHeight: 400, pageX: 10, pageY: 20 };
  // Other viewers copy some room round the ink as well.
  for (const room of [0, 8]) for (const [left, bottom] of [[100, 200], [10, 20], [190, 20], [170, 40], [10, 410], [190, 410]] as const) {
    const there = [[left, bottom, left + 20, bottom + 10]];
    const copy = { annotationType: AnnotationEditorType.INK, pageIndex: 0, color: [0, 0, 0], rect: [left - room, bottom - room, left + 20 + room, bottom + 10 + room] };
    for (let times = 0; times < 10; times += 1) {
      const own = placeCopies([copy], page, there)[0]!.rect.map((side, index) => side + (index < 2 ? room : -room));
      for (const [x, y] of there) expect(Math.max(Math.abs(x! - own[0]!), Math.abs(y! - own[1]!)), `${room} ${left} ${bottom} ${times}`).toBeGreaterThan(5);
      there.push(own);
    }
  }
});

test("Rule: marks cut on one page land in the same places on another", async () => {
  for (const more of ["", "/Rotate 90"]) {
    const { manager, viewer, eventBus, copies, saved } = await openWithMarks(more);
    const before = copies();
    manager.selectAll();
    manager.delete();
    viewer.currentPageNumber = 2;
    eventBus.dispatch("pagechanging", { pageNumber: 2 });
    paste(before);
    await vi.waitFor(() => expect(saved()).toHaveLength(3));
    expect(saved().map(({ pageIndex }) => pageIndex)).toEqual([1, 1, 1]);
    expect(moved(saved(), before), more).toEqual(before.map(() => near([0, 0, 0, 0])));
  }
});

test("Rule: marks copied on a larger page lie whole on this one, all of them smaller if they have to be, and as they lay to each other", async () => {
  const boxOf = (marks: Copy[]) => [0, 1, 2, 3].map((side) => Math[side < 2 ? "min" : "max"](...marks.map(({ rect }) => rect[side]!))) as [number, number, number, number];
  for (const [larger, right, up, isHigh] of [[1, 700, 900, false], [1, -700, -900, false], [60, 300, 0, false], [90, 0, 0, true]] as const) {
    const { manager, copies, saved } = await openWithMarks();
    const own = isHigh ? copies().slice(1, 2) : copies();
    const move = (path: number[]) => path.map((place, index) => (index % 2 === 0 ? place * (isHigh ? 1 : larger) + right : place * larger + up));
    const there = own.map(({ rect, thickness, fontSize, paths, ...copy }) => ({
      ...copy,
      rect: move(rect),
      ...(thickness !== undefined && { thickness: thickness * larger }),
      ...(fontSize !== undefined && { fontSize: fontSize * larger }),
      ...(paths && { paths: { lines: paths.lines.map(move), points: paths.points.map(move) } }),
    }));
    manager.selectAll();
    manager.delete();
    paste(there);
    await vi.waitFor(() => expect(saved()).toHaveLength(own.length));
    const now = saved() as (Copy & { lines?: Float32Array[] })[];
    const message = `${larger} ${right}`;
    const [[left, bottom, far, top], wanted] = [boxOf(now), boxOf(there)];
    expect([left - 10, bottom - 20, 210 - far, 420 - top].every((room) => room > -0.01), message).toBe(true);
    const size = Math.min(1, 200 / (wanted[2] - wanted[0]), 400 / (wanted[3] - wanted[1]));
    expect((far - left) / (wanted[2] - wanted[0]), message).toBeCloseTo(size);
    now.forEach(({ rect, thickness, fontSize, paths, lines }, index) => {
      expect(rect, message).toEqual(near(there[index]!.rect.map((side, place) => (place % 2 === 0 ? left + (side - wanted[0]) * size : bottom + (side - wanted[1]) * size))));
      if (thickness) expect(thickness, message).toBeCloseTo(there[index]!.thickness! * size);
      if (fontSize) expect(fontSize, message).toBeCloseTo(there[index]!.fontSize! * size);
      const ink = [...(lines ?? []), ...(paths?.points ?? [])].flatMap((line) => [...line]);
      const isInside = (place: number, side: number) => Number.isNaN(place) || (place > rect[side % 2]! - 0.01 && place < rect[(side % 2) + 2]! + 0.01);
      expect(ink.every(isInside), message).toBe(true);
    });
  }
});

test("Rule: only marks that this app makes come in by pasting or dropping, as one step to undo", async () => {
  const { marks, manager, draw, saved, undoSteps } = await openPages();
  const { page } = await draw();
  const field = document.createElement("input");
  document.body.append(field);
  const any = { annotationType: AnnotationEditorType.INK, rect: [20, 30, 40, 50] };
  paste([any], { type: "text/plain", field });
  paste([any], { field });
  await settled();
  expect(manager.getMode()).toBe(AnnotationEditorType.NONE);
  await marks.addInView(tick);
  const [copy] = [...manager.getEditors(0)].map((mark) => mark.serialize(true) as Copy);
  paste([copy!], { type: "image/png" });
  paste([copy!], { field });
  // A dialog waits for its own answer, wherever the keyboard is.
  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  dialog.showModal();
  paste([copy!]);
  dialog.remove();
  // As another PDF viewer copies them.
  const [highlight, picture] = [AnnotationEditorType.HIGHLIGHT, AnnotationEditorType.STAMP].map((annotationType) => ({ ...copy, annotationType, bitmapUrl: "" }));
  paste([highlight!, picture!]);
  // Any website can put something on the clipboard.
  const withoutWords = { ...copy, annotationType: AnnotationEditorType.FREETEXT, value: null };
  const withoutPlaces = [undefined, [20, 30, 40], [20, 30, 40, null]].map((rect) => ({ ...copy, rect }));
  for (const broken of ["", "[{", "{}", "[null]", ...[withoutWords, ...withoutPlaces].map((mark) => JSON.stringify([mark]))]) paste(broken);
  const dataTransfer = { items: [{ type: "image/png", getAsFile: () => new File([], "photo.png") }] };
  for (const name of ["dragover", "drop"]) {
    expect(document.body.dispatchEvent(Object.assign(new Event(name, anyEvent), { dataTransfer })), name).toBe(true);
  }
  await settled();
  expect(saved()).toHaveLength(1);
  paste([highlight!, copy!, withoutWords, copy!, picture!]);
  await vi.waitFor(() => expect(saved()).toHaveLength(3));
  expect(saved().map(({ annotationType }) => annotationType)).toEqual(Array(3).fill(AnnotationEditorType.INK));
  expect(page.querySelectorAll("[stroke-width]")).toHaveLength(3);
  await settled();
  expect(await undoSteps()).toBe(2);
  expect(saved()).toEqual([]);
});

test("Rule: a signature that was drawn in Firefox stays the lines it is", async () => {
  const { marks, manager, draw, saved } = await openPages();
  const { page } = await draw();
  await marks.addInView(tick);
  const [copy] = [...manager.getEditors(0)].map((mark) => mark.serialize(true) as Copy);
  paste([{ ...copy, annotationType: AnnotationEditorType.SIGNATURE, isSignature: true, areContours: false, uuid: null, opacity: undefined, thickness: 3, color: [0, 0, 0] }]);
  await vi.waitFor(() => expect(saved()).toHaveLength(2));
  expect(saved()[1]).toMatchObject({ annotationType: AnnotationEditorType.INK, thickness: 3, opacity: 1, color: [0, 0, 0] });
  const lines = [...page.querySelectorAll("[stroke-width]")];
  expect(lines.map((line) => [line.getAttribute("fill"), line.getAttribute("stroke")])).toEqual([["none", "#cc0000"], ["none", "#000000"]]);
});

test("Rule: marks can be pasted into a PDF that was just opened, also while its page is still being drawn, unless the person chooses something else by then", async () => {
  const first = await openWithMarks();
  const before = first.copies();
  first.close();
  // Before pdf.js is ready for marks at all.
  const opening = await openPages(undefined, () => paste(before));
  await opening.draw();
  await vi.waitFor(() => expect(opening.saved()).toHaveLength(3));
  opening.close();
  const { marks, manager, draw, saved, viewer, eventBus } = await openPages();
  await draw();
  paste(before);
  await vi.waitFor(() => expect(saved()).toHaveLength(3));
  // A click still adds what the pressed button says.
  await marks.setTool(text);
  paste(before);
  await vi.waitFor(() => expect(saved()).toHaveLength(6));
  expect(manager.getMode()).toBe(AnnotationEditorType.FREETEXT);
  await marks.setTool(null);
  viewer.currentPageNumber = 2;
  eventBus.dispatch("pagechanging", { pageNumber: 2 });
  paste(before);
  await settled();
  void marks.setTool(null);
  paste(before);
  await settled();
  expect(saved()).toHaveLength(6);
  await draw(2);
  await vi.waitFor(() => expect(saved()).toHaveLength(9));
  await settled();
  expect(saved()).toHaveLength(9);
});

test("Rule: a mark that is being sized by keys is copied and cut as large as it is by then", async () => {
  for (const name of ["copy", "cut"]) {
    const { marks, manager, draw } = await openPages();
    await draw();
    await marks.addInView(tick);
    const [mark] = manager.getEditors(0);
    const widthOf = ({ paths }: Copy) => { const across = paths!.points.flatMap((line) => line.filter((_, index) => index % 2 === 0)); return Math.max(...across) - Math.min(...across); };
    const before = widthOf(mark.serialize(true) as Copy);
    press("Enter");
    press("ArrowLeft", { ctrlKey: true });
    const setData = vi.fn();
    document.body.dispatchEvent(Object.assign(new Event(name, anyEvent), { clipboardData: { setData } }));
    const [copy] = JSON.parse(setData.mock.calls[0]![1]) as [Copy];
    expect(widthOf(copy), name).toBeGreaterThan(before + 3);
    expect([...manager.getEditors(0)], name).toHaveLength(name === "cut" ? 0 : 1);
  }
});

test("Rule: pdf.js's types are changed once, however many pages are drawn", async () => {
  const { marks, manager, draw } = await openPages();
  await draw();
  await marks.addInView(text);
  const [{ render, unselect }] = manager.getEditors(0);
  await draw(2);
  await marks.addInView(text);
  const box = [...manager.getEditors(0)].at(-1);
  expect([box.render, box.unselect]).toEqual([render, unselect]);
});
