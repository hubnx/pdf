import { inkPath, type Ink } from "../signature/trace.ts";

const svgNamespace = "http://www.w3.org/2000/svg";

/** Ink as a picture that stays sharp at any size. Whatever holds it says what it shows. */
export function makeInkPicture({ ownerDocument, ink, colour }: { ownerDocument: Document; ink: Ink; colour: string }): SVGSVGElement {
  const svg = ownerDocument.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", `0 0 ${ink.width} ${ink.height}`);
  svg.setAttribute("aria-hidden", "true");
  const path = ownerDocument.createElementNS(svgNamespace, "path");
  path.setAttribute("d", inkPath(ink));
  path.setAttribute("fill", colour);
  svg.append(path);
  return svg;
}
