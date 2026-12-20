import type { SignatureInkColour } from "../signature/draw.ts";
import { expandPageSelection, type PageSelectionTarget } from "./page-selection.ts";
import type { StampContent } from "./stamps.ts";

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Kept as its own union because TypeScript's Omit<PlacedItem, ...> does not distribute over unions.
export type PlacedItemPayload =
  | { kind: "signature"; signatureAssetId: string; inkColour: SignatureInkColour }
  | { kind: "initials"; signatureAssetId: string; inkColour: SignatureInkColour }
  | { kind: "stamp"; content: StampContent }
  | { kind: "empty-signature-field"; fieldName: string; promptLabel: string; required: boolean };

export type PlacedItem = { id: string; pageNumber: number; box: NormalizedBox } & PlacedItemPayload;

const minBoxSize = 0.02;
const defaultPasteOffset = 0.02;
const boundsEpsilon = 1e-9;

class PlacementError<Code extends string> extends Error {
  readonly code: Code;
  constructor(name: string, code: Code, message: string) {
    super(message);
    this.name = name;
    this.code = code;
  }
}

export class InvalidPlacementBoxError extends PlacementError<"INVALID_PLACEMENT_BOX"> {
  constructor(message: string) { super("InvalidPlacementBoxError", "INVALID_PLACEMENT_BOX", message); }
}

export class PlacementNotFoundError extends PlacementError<"PLACEMENT_NOT_FOUND"> {
  constructor(id: string) { super("PlacementNotFoundError", "PLACEMENT_NOT_FOUND", `Placed item "${id}" was not found.`); }
}

export class DuplicatePlacementIdError extends PlacementError<"DUPLICATE_PLACEMENT_ID"> {
  constructor(id: string) {
    super("DuplicatePlacementIdError", "DUPLICATE_PLACEMENT_ID", `Placed item "${id}" already exists.`);
  }
}

export class DuplicateFieldNameError extends PlacementError<"DUPLICATE_FIELD_NAME"> {
  constructor(fieldName: string, pageNumber: number) {
    super("DuplicateFieldNameError", "DUPLICATE_FIELD_NAME", `Signature field "${fieldName}" already exists on page ${pageNumber}.`);
  }
}

export class UnsupportedInkColourError extends PlacementError<"UNSUPPORTED_INK_COLOUR"> {
  constructor(kind: string) { super("UnsupportedInkColourError", "UNSUPPORTED_INK_COLOUR", `Cannot change ink colour on a ${kind}.`); }
}

export class ClipboardEmptyError extends PlacementError<"CLIPBOARD_EMPTY"> {
  constructor() { super("ClipboardEmptyError", "CLIPBOARD_EMPTY", "Nothing has been copied to paste."); }
}

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(Math.max(value, minimum), maximum);

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`Expected finite ${name}, received ${String(value)}.`);
}

function validateBox({ x, y, width, height }: NormalizedBox): NormalizedBox {
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new InvalidPlacementBoxError("Placement box coordinates must be finite numbers.");
  }
  if (width < minBoxSize || height < minBoxSize) {
    throw new InvalidPlacementBoxError(`Placement box width and height must be at least ${minBoxSize}.`);
  }
  if (x < 0 || y < 0 || x + width > 1 + boundsEpsilon || y + height > 1 + boundsEpsilon) {
    throw new InvalidPlacementBoxError("Placement box must stay within [0, 1] page bounds.");
  }
  const clampedWidth = Math.min(width, 1);
  const clampedHeight = Math.min(height, 1);
  return {
    x: x + clampedWidth > 1 ? 1 - clampedWidth : x,
    y: y + clampedHeight > 1 ? 1 - clampedHeight : y,
    width: clampedWidth,
    height: clampedHeight,
  };
}

function cloneItem(item: PlacedItem): PlacedItem {
  const box = { ...item.box };
  return item.kind === "stamp" ? { ...item, box, content: { ...item.content } } : { ...item, box };
}

export function createPlacementBoard(options: { totalPages: number; nextId: () => string }) {
  const { totalPages, nextId } = options;
  expandPageSelection({ target: { mode: "one", pageNumber: 1 }, totalPages });

  const items = new Map<string, PlacedItem>();
  let clipboard: PlacedItem | undefined;

  const requireItem = (id: string): PlacedItem => {
    const item = items.get(id);
    if (item === undefined) throw new PlacementNotFoundError(id);
    return item;
  };

  const hasFieldName = (pageNumber: number, fieldName: string): boolean =>
    [...items.values()].some(
      (item) => item.pageNumber === pageNumber && item.kind === "empty-signature-field" && item.fieldName === fieldName,
    );

  function nextFieldName(pageNumber: number, baseName: string): string {
    let suffix = 2;
    while (hasFieldName(pageNumber, `${baseName}_${suffix}`)) suffix += 1;
    return `${baseName}_${suffix}`;
  }

  return {
    placeAcrossPages(placeOptions: { target: PageSelectionTarget; box: NormalizedBox; payload: PlacedItemPayload }): readonly PlacedItem[] {
      const pages = expandPageSelection({ target: placeOptions.target, totalPages });
      const box = validateBox(placeOptions.box);

      if (placeOptions.payload.kind === "empty-signature-field") {
        for (const pageNumber of pages) {
          if (hasFieldName(pageNumber, placeOptions.payload.fieldName)) {
            throw new DuplicateFieldNameError(placeOptions.payload.fieldName, pageNumber);
          }
        }
      }

      const seenIds = new Set<string>();
      const pending = pages.map((pageNumber) => {
        const id = nextId();
        if (items.has(id) || seenIds.has(id)) throw new DuplicatePlacementIdError(id);
        seenIds.add(id);
        return cloneItem({ ...placeOptions.payload, id, pageNumber, box });
      });

      for (const item of pending) items.set(item.id, item);
      return pending.map(cloneItem);
    },

    move({ id, x, y }: { id: string; x: number; y: number }): PlacedItem {
      const item = requireItem(id);
      assertFinite(x, "x");
      assertFinite(y, "y");
      item.box = { ...item.box, x: clamp(x, 0, 1 - item.box.width), y: clamp(y, 0, 1 - item.box.height) };
      return cloneItem(item);
    },

    resize({ id, width: targetWidth, height: targetHeight, lockAspectRatio }: {
      id: string;
      width: number;
      height: number;
      lockAspectRatio?: boolean;
    }): PlacedItem {
      const item = requireItem(id);
      assertFinite(targetWidth, "width");
      assertFinite(targetHeight, "height");
      const maxWidth = 1 - item.box.x;
      const maxHeight = 1 - item.box.y;

      let width: number;
      let height: number;
      if (lockAspectRatio) {
        const ratio = item.box.width / item.box.height;
        const requestedWidth =
          targetHeight !== item.box.height && targetWidth === item.box.width ? targetHeight * ratio : targetWidth;
        width = clamp(requestedWidth, Math.max(minBoxSize, minBoxSize * ratio), Math.min(maxWidth, maxHeight * ratio));
        height = width / ratio;
      } else {
        width = clamp(targetWidth, minBoxSize, maxWidth);
        height = clamp(targetHeight, minBoxSize, maxHeight);
      }

      item.box = { ...item.box, width, height };
      return cloneItem(item);
    },

    setInkColour({ id, inkColour }: { id: string; inkColour: SignatureInkColour }): PlacedItem {
      const item = requireItem(id);
      if (item.kind === "signature" || item.kind === "initials") {
        item.inkColour = inkColour;
        return cloneItem(item);
      }
      if (item.kind === "stamp" && item.content.kind === "word-stamp") {
        item.content = { ...item.content, inkColour };
        return cloneItem(item);
      }
      throw new UnsupportedInkColourError(item.kind === "stamp" ? "picture seal" : "empty signature field");
    },

    copy(id: string): void {
      clipboard = cloneItem(requireItem(id));
    },

    paste(pasteOptions?: { targetPageNumber?: number; offset?: number }): PlacedItem {
      if (clipboard === undefined) throw new ClipboardEmptyError();
      const targetPageNumber = pasteOptions?.targetPageNumber ?? clipboard.pageNumber;
      expandPageSelection({ target: { mode: "one", pageNumber: targetPageNumber }, totalPages });
      const offset = pasteOptions?.offset ?? defaultPasteOffset;
      assertFinite(offset, "offset");

      const box: NormalizedBox = {
        x: clamp(clipboard.box.x + offset, 0, 1 - clipboard.box.width),
        y: clamp(clipboard.box.y + offset, 0, 1 - clipboard.box.height),
        width: clipboard.box.width,
        height: clipboard.box.height,
      };
      const id = nextId();
      if (items.has(id)) throw new DuplicatePlacementIdError(id);
      const base = cloneItem(clipboard);
      const pasted: PlacedItem =
        base.kind === "empty-signature-field"
          ? { ...base, id, pageNumber: targetPageNumber, box, fieldName: nextFieldName(targetPageNumber, base.fieldName) }
          : { ...base, id, pageNumber: targetPageNumber, box };

      items.set(pasted.id, pasted);
      return cloneItem(pasted);
    },

    remove(id: string): void {
      requireItem(id);
      items.delete(id);
    },

    list(listOptions?: { pageNumber?: number }): readonly PlacedItem[] {
      const pageNumber = listOptions?.pageNumber;
      if (pageNumber !== undefined) {
        expandPageSelection({ target: { mode: "one", pageNumber }, totalPages });
      }
      return [...items.values()]
        .filter((item) => pageNumber === undefined || item.pageNumber === pageNumber)
        .map(cloneItem);
    },
  };
}
