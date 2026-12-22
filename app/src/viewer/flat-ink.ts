// Lines and dots. pdf.js stretches a mark's ink with its box, and flat ink would soon stand out of a box that gets higher.
// So a line gets longer by its two ends, and a dot keeps its size.

/** Places and sizes are shares of the page. */
interface InkMark {
  div: HTMLElement;
  height: number;
  rotation: number;
  /** The page in pixels, and how many of them make a point. */
  parentDimensions: readonly [width: number, height: number];
  parentScale: number;
  /** Its box lies on the page as the reader saw it turned when the mark was made. */
  _drawOutlines: { box: Float32Array; thickness: number };
  _willKeepAspectRatio: boolean;
  makeResizable(): void;
  _onResized(): void;
}

/** How far the ink reaches across and down, in points, without its own thickness. */
function reachOf({ _drawOutlines: { box, thickness }, rotation, parentDimensions: [pageWidth, pageHeight], parentScale }: InkMark) {
  const [across, down] = rotation % 180 === 0 ? [pageWidth, pageHeight] : [pageHeight, pageWidth];
  return { across: (box[2]! * across) / parentScale - thickness, down: (box[3]! * down) / parentScale - thickness };
}

/** In points. No other shape gets so low at the smallest size a mark can have. */
const flat = 0.1;
const isFlat = (mark: InkMark) => reachOf(mark).down <= flat;

/** Takes the prototype of pdf.js's drawn marks. */
export function sizeFlatInk(ink: object): void {
  const { makeResizable, _onResized } = ink as InkMark;
  Object.assign(ink, {
    // pdf.js rounds a height to a ten-thousandth of the page's. On a large page that makes a line noticeably higher.
    _onResized(this: InkMark) {
      const { _drawOutlines: { box }, rotation, parentDimensions: [pageWidth, pageHeight] } = this;
      if (isFlat(this)) this.height = box[3]! * (rotation % 180 === 0 ? 1 : pageWidth / pageHeight);
      _onResized.call(this);
    },
    makeResizable(this: InkMark) {
      if (isFlat(this)) this._willKeepAspectRatio = false;
      makeResizable.call(this);
      if (isFlat(this)) for (const handle of this.div.querySelectorAll(".resizer:not(.middleLeft, .middleRight)")) handle.remove();
    },
  });
  Object.defineProperty(ink, "isResizable", { get(this: InkMark) { return reachOf(this).across > flat; } });
  Object.defineProperty(ink, "isFlat", { get(this: InkMark) { return isFlat(this); } });
}
