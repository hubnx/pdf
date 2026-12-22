import {
  computeCombedCharacterPositions, type FlatPdfMark, formatDateMark, validateFlatPdfMark,
} from "../fill/marks.ts";

export function makeMarkLayer({ document, pageNumber, widthPoints, heightPoints, marks, label }: {
  document: Document;
  pageNumber: number;
  widthPoints: number;
  heightPoints: number;
  marks: readonly FlatPdfMark[];
  label: string;
}): SVGSVGElement {
  function svg<Tag extends keyof SVGElementTagNameMap>(tag: Tag, attributes: Record<string, string | number>) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    return element;
  }

  // The displayed page supplies the zoom. Its top left is the preview's origin.
  const layer = svg("svg", {
    viewBox: `0 0 ${widthPoints} ${heightPoints}`,
    width: "100%", height: "100%", "pointer-events": "none",
    role: "img", "aria-label": label,
  });
  const shorterSide = Math.min(widthPoints, heightPoints);
  for (const mark of marks) {
    if (mark.pageNumber !== pageNumber) continue;
    validateFlatPdfMark(mark);
    const group = svg("g", { "data-mark-id": mark.id });
    drawMark(group, mark);
    layer.append(group);
  }
  return layer;

  function drawMark(group: SVGGElement, mark: FlatPdfMark) {
    if (mark.kind === "text" || mark.kind === "date") {
      const baseline = mark.position.y * heightPoints;
      const startX = mark.position.x;
      const attributes = { y: baseline, "font-size": mark.fontSizePoints, fill: mark.colourHex };
      function addText(content: string, x: number, anchor: "start" | "middle") {
        const text = svg("text", { ...attributes, x: x * widthPoints, "text-anchor": anchor });
        text.style.whiteSpace = "pre";
        text.textContent = content;
        group.append(text);
      }

      if (mark.kind === "text" && mark.comb) {
        const positions = computeCombedCharacterPositions({ text: mark.text, startX, ...mark.comb });
        for (const { character, centreX } of positions) addText(character, centreX, "middle");
      } else {
        addText(mark.kind === "date" ? formatDateMark(mark) : mark.text, startX, "start");
      }
      return;
    }

    if (mark.kind === "dot") {
      group.append(svg("circle", {
        cx: mark.centre.x * widthPoints, cy: mark.centre.y * heightPoints,
        r: mark.radiusRatio * shorterSide, fill: mark.colourHex,
      }));
      return;
    }

    const outline = {
      fill: "none", stroke: mark.colourHex, "stroke-width": mark.strokeWidthPoints,
      "stroke-linecap": "round",
    };
    if (mark.kind === "line") {
      group.append(svg("line", {
        ...outline,
        x1: mark.start.x * widthPoints, y1: mark.start.y * heightPoints,
        x2: mark.end.x * widthPoints, y2: mark.end.y * heightPoints,
      }));
      return;
    }

    const x = mark.bounds.x * widthPoints;
    const y = mark.bounds.y * heightPoints;
    const width = mark.bounds.width * widthPoints;
    const height = mark.bounds.height * heightPoints;
    const right = x + width;
    const bottom = y + height;
    switch (mark.kind) {
      case "tick":
        group.append(svg("polyline", {
          ...outline, points: `${x},${y + height / 2} ${x + 0.35 * width},${bottom} ${right},${y}`,
        }));
        break;
      case "cross":
        group.append(
          svg("line", { ...outline, x1: x, y1: y, x2: right, y2: bottom }),
          svg("line", { ...outline, x1: right, y1: y, x2: x, y2: bottom }),
        );
        break;
      case "circle":
        group.append(svg("circle", {
          ...outline, cx: x + width / 2, cy: y + height / 2, r: Math.min(width, height) / 2,
        }));
        break;
      case "rectangle":
        group.append(svg("rect", { ...outline, x, y, width, height }));
        break;
    }
  }
}
