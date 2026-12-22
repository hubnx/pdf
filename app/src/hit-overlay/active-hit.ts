import type { SearchMatch } from "../viewer/search.ts";

export interface ShowActiveHitOptions {
  textLayer: HTMLElement;
  overlay: HTMLElement;
  pageNumber: number;
  match: SearchMatch | null;
}

const SHOW_TEXT_NODES = 4;

function resolveMatchRange({ textLayer, startOffset, endOffset, matchedText }: {
  textLayer: HTMLElement;
  startOffset: number;
  endOffset: number;
  matchedText: string;
}): Range | null {
  const ownerDocument = textLayer.ownerDocument;
  const showText = ownerDocument.defaultView?.NodeFilter.SHOW_TEXT ?? SHOW_TEXT_NODES;
  const walker = ownerDocument.createTreeWalker(textLayer, showText);
  let offset = 0;
  let startNode: Text | null = null;
  let startNodeOffset = 0;
  let endNode: Text | null = null;
  let endNodeOffset = 0;

  for (let current = walker.nextNode(); current !== null; current = walker.nextNode()) {
    const textNode = current as Text;
    const nextOffset = offset + textNode.data.length;

    // Require strict upper bound for start so empty nodes and trailing boundaries advance to the next node.
    if (startNode === null && startOffset >= offset && startOffset < nextOffset) {
      startNode = textNode;
      startNodeOffset = startOffset - offset;
    }
    if (endOffset > offset && endOffset <= nextOffset) {
      endNode = textNode;
      endNodeOffset = endOffset - offset;
      break;
    }
    offset = nextOffset;
  }

  if (startNode === null || endNode === null) return null;

  const range = ownerDocument.createRange();
  range.setStart(startNode, startNodeOffset);
  range.setEnd(endNode, endNodeOffset);
  // Refuse stale or partial layers rather than highlighting the wrong text.
  if (range.toString() !== matchedText) return null;
  return range;
}

export function showActiveHit({ textLayer, overlay, pageNumber, match }: ShowActiveHitOptions): number {
  overlay.replaceChildren();
  overlay.setAttribute("aria-hidden", "true");
  overlay.inert = true;
  overlay.style.pointerEvents = "none";
  overlay.style.userSelect = "none";

  if (match === null || match.pageNumber !== pageNumber) return 0;
  if (match.startOffset < 0 || match.endOffset <= match.startOffset) return 0;

  const range = resolveMatchRange({
    textLayer,
    startOffset: match.startOffset,
    endOffset: match.endOffset,
    matchedText: match.matchedText,
  });
  if (range === null) return 0;

  const clientRects = range.getClientRects();
  if (clientRects.length === 0) return 0;

  const overlayRect = overlay.getBoundingClientRect();
  const ownerDocument = overlay.ownerDocument;
  const fragment = ownerDocument.createDocumentFragment();
  let paintedCount = 0;

  for (let index = 0; index < clientRects.length; index++) {
    const rect = clientRects[index];
    if (!rect || !(rect.width > 0 && rect.height > 0)) continue;

    const box = ownerDocument.createElement("div");
    Object.assign(box.style, {
      position: "absolute",
      left: `${rect.left - overlayRect.left}px`,
      top: `${rect.top - overlayRect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      boxSizing: "border-box",
      borderRadius: "2px",
      backgroundColor: "rgb(from var(--hubnx-focus-ring) r g b / 0.24)",
      outlineWidth: "2px",
      outlineStyle: "solid",
      outlineColor: "var(--hubnx-focus-ring)",
      pointerEvents: "none",
      userSelect: "none",
    });
    fragment.append(box);
    paintedCount++;
  }

  if (paintedCount > 0) overlay.append(fragment);
  return paintedCount;
}
