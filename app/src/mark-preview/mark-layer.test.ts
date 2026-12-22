// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createFlatMarksStore } from "../fill/history.ts";
import { type FlatPdfMark, formatDateMark, InvalidMarkError } from "../fill/marks.ts";
import { makeMarkLayer } from "./mark-layer.ts";

const page = { document, pageNumber: 2, widthPoints: 800, heightPoints: 400, label: "Marks on page 2" };
const ink = { pageNumber: page.pageNumber, colourHex: "#ae123F" };
const position = { x: 0.125, y: 0.75 };
const text = { ...ink, id: "entry", kind: "text", position, text: "Entry", fontSizePoints: 14 } as const;
const box = { ...ink, bounds: { x: 0.125, y: 0.25, width: 0.25, height: 0.25 }, strokeWidthPoints: 2 };

function preview(marks: readonly FlatPdfMark[]) {
  return makeMarkLayer({ ...page, marks });
}

function expectAttributes(element: Element, attributes: Record<string, string | number>) {
  for (const [name, value] of Object.entries(attributes)) {
    expect(element.getAttribute(name), name).toBe(String(value));
  }
}

test("the layer fills the displayed page, names the image and lets pointer events through", () => {
  const layer = preview([]);
  expect(layer.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expectAttributes(layer, {
    viewBox: "0 0 800 400", width: "100%", height: "100%",
    role: "img", "aria-label": page.label, "pointer-events": "none",
  });
});

test("only the requested page is drawn in store order and undo removes the last mark on redraw", () => {
  const store = createFlatMarksStore();
  store.addMark({ ...text, id: "second" });
  store.addMark({ ...text, id: "other", pageNumber: 1, text: "Other page" });
  store.addMark({ ...box, id: "first", kind: "cross" });
  const render = () => preview(store.listMarks());
  const ids = (layer: SVGSVGElement) => Array.from(layer.querySelectorAll("g"), group => group.dataset.markId);
  const layer = render();
  expect(ids(layer)).toEqual(["second", "first"]);
  expect(layer.textContent).toBe(text.text);
  store.undo();
  expect(ids(render())).toEqual(["second"]);
});

test("outlined marks scale each axis separately and keep round ends and point widths", () => {
  const layer = preview([
    { ...box, id: "tick", kind: "tick" },
    { ...box, id: "cross", kind: "cross" },
    { ...box, id: "circle", kind: "circle" },
    { ...box, id: "rectangle", kind: "rectangle" },
    { ...ink, id: "line", kind: "line", start: position, end: { x: 1, y: 0 }, strokeWidthPoints: 3.5 },
  ]);
  expectAttributes(layer.querySelector("polyline")!, { points: "100,150 170,200 300,100" });
  const diagonals = layer.querySelectorAll('[data-mark-id="cross"] line');
  expect(diagonals).toHaveLength(2);
  expectAttributes(diagonals[0]!, { x1: 100, y1: 100, x2: 300, y2: 200 });
  expectAttributes(diagonals[1]!, { x1: 300, y1: 100, x2: 100, y2: 200 });
  expectAttributes(layer.querySelector("circle")!, { cx: 200, cy: 150, r: 50 });
  expectAttributes(layer.querySelector("rect")!, { x: 100, y: 100, width: 200, height: 100 });
  const line = layer.querySelector('[data-mark-id="line"] line')!;
  expectAttributes(line, { x1: 100, y1: 300, x2: 800, y2: 0 });
  for (const shape of layer.querySelectorAll("g > *")) {
    expectAttributes(shape, {
      fill: "none", stroke: ink.colourHex, "stroke-linecap": "round", "stroke-width": shape === line ? 3.5 : 2,
    });
  }
});

test("a solid dot takes its radius from the shorter page side", () => {
  const layer = preview([{ ...ink, id: "dot", kind: "dot", centre: position, radiusRatio: 0.025 }]);
  expectAttributes(layer.querySelector("circle")!, { cx: 100, cy: 300, r: 10, fill: ink.colourHex });
});

test("a date uses the chosen format at the start of its baseline", () => {
  const date = {
    ...ink, id: "date", kind: "date", position, fontSizePoints: 12, isoDate: "2026-03-08", format: "D MMM YYYY",
  } as const;
  const node = preview([date]).querySelector("text")!;
  expect(node.textContent).toBe(formatDateMark(date));
  expectAttributes(node, { x: 100, y: 300, "text-anchor": "start", "font-size": 12, fill: ink.colourHex });
});

test("a comb centres whole graphemes and stops when the boxes run out", () => {
  const layer = preview([{ ...text, text: "😀e\u0301X", comb: { boxCount: 2, boxWidthRatio: 0.25 } }]);
  const nodes = layer.querySelectorAll("text");
  expect(Array.from(nodes, node => node.textContent)).toEqual(["😀", "e\u0301"]);
  expectAttributes(nodes[0]!, { x: 200 });
  expectAttributes(nodes[1]!, { x: 400 });
  for (const node of nodes) {
    expectAttributes(node, { y: 300, "text-anchor": "middle", "font-size": 14, fill: ink.colourHex });
  }
});

test("spaces and markup remain literal text without creating SVG children", () => {
  const content = '  A  <circle r="2"/> & </text><image href="photo"/>  ';
  const layer = preview([{ ...text, text: content }]);
  const node = layer.querySelector("text")!;
  expect(node.style.whiteSpace).toBe("pre");
  expect(node.textContent).toBe(content);
  expect(node.childElementCount).toBe(0);
  expect(layer.querySelector("circle, image")).toBeNull();
  expectAttributes(node, { x: 100, y: 300, "text-anchor": "start", "font-size": 14, fill: ink.colourHex });
});

test("invalid geometry on this page raises the existing mark error", () => {
  const invalid = { ...text, position: { x: 1.1, y: 0 } };
  expect(() => preview([invalid])).toThrow(InvalidMarkError);
  expect(preview([{ ...invalid, pageNumber: 1 }]).childElementCount).toBe(0);
});

test("rendering leaves the supplied list and nested mark geometry unchanged", () => {
  const marks: FlatPdfMark[] = [
    { ...box, id: "rectangle", kind: "rectangle" },
    { ...text, comb: { boxCount: 3, boxWidthRatio: 0.125 } },
  ];
  const before = structuredClone(marks);
  preview(marks);
  expect(marks).toEqual(before);
});
