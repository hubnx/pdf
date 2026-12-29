// Drawings from Lucide 1.94.0 (lucide.dev), which took some from Feather. Lucide: ISC, © 2026 Lucide Icons and
// Contributors. Feather: MIT, © 2013-present Cole Bemis. Both notices are on the licences page.
const drawings = {
  back: ["m12 19-7-7 7-7", "M19 12H5"],
  circle: ["M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0"],
  cross: ["M18 6 6 18", "m6 6 12 12"],
  date: ["M8 2v3", "M16 2v3", "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M3 9h18"],
  dot: ["M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0"],
  download: ["M12 15V3", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5"],
  minus: ["M5 12h14"],
  next: ["m9 18 6-6-6-6"],
  plus: ["M5 12h14", "M12 5v14"],
  previous: ["m15 18-6-6 6-6"],
  rectangle: ["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13"],
  share: ["M12 2v13", "m16 6-4-4-4 4", "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"],
  text: ["M12 4v16", "M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2", "M9 20h6"],
  tick: ["M20 6 9 17l-5-5"],
  trash: ["M10 11v6", "M14 11v6", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M3 6h18", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"],
} as const;

export type IconName = keyof typeof drawings;

/** One icon in the text's own colour. Its button carries the words, so screen readers skip the drawing. */
export function makeIcon({ ownerDocument, name, size = 20 }: { ownerDocument: Document; name: IconName; size?: number }): SVGSVGElement {
  const svg = ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
  const attributes = {
    viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true,
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, String(value));
  for (const d of drawings[name]) {
    const path = ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
