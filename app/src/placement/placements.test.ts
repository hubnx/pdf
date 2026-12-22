import { expect, test } from "vitest";
import { InvalidPageSelectionError } from "./page-selection.ts";
import {
  ClipboardEmptyError,
  createPlacementBoard,
  DuplicateFieldNameError,
  DuplicatePlacementIdError,
  InvalidPlacementBoxError,
  PlacementNotFoundError,
  UnsupportedInkColourError,
} from "./placements.ts";
import { createWordStampContent } from "./stamps.ts";

function makeBoard(totalPages = 5) {
  let sequence = 0;
  return createPlacementBoard({
    totalPages,
    nextId: () => `item-${++sequence}`,
  });
}

test("placing initials on odd pages creates independent items on every odd page", () => {
  const board = makeBoard(5);
  const box = { x: 0.75, y: 0.85, width: 0.15, height: 0.08 };
  const placed = board.placeAcrossPages({
    target: { mode: "odd" },
    box,
    payload: { kind: "initials", signatureAssetId: "init-1", inkColour: "blue" },
  });

  expect(placed.map((item) => item.pageNumber)).toEqual([1, 3, 5]);
  expect(placed.map((item) => item.id)).toEqual(["item-1", "item-2", "item-3"]);
  expect(placed.every((item) => item.box.x === 0.75 && item.box.width === 0.15)).toBe(true);

  board.move({ id: "item-1", x: 0.1, y: 0.2 });
  expect(board.list({ pageNumber: 1 })[0]?.box).toEqual({ x: 0.1, y: 0.2, width: 0.15, height: 0.08 });
  expect(board.list({ pageNumber: 3 })[0]?.box).toEqual(box);
});

test("move, resize with aspect lock, ink colour update, copy/paste, and delete work end to end", () => {
  const board = makeBoard(4);
  const [signature] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.2, y: 0.2, width: 0.2, height: 0.1 },
    payload: { kind: "signature", signatureAssetId: "sig-1", inkColour: "black" },
  });
  expect(signature).toBeDefined();
  const signatureId = signature!.id;

  const moved = board.move({ id: signatureId, x: 0.95, y: -0.5 });
  expect(moved.box).toEqual({ x: 0.8, y: 0, width: 0.2, height: 0.1 });

  board.move({ id: signatureId, x: 0.5, y: 0.5 });
  const resized = board.resize({ id: signatureId, width: 0.4, height: 0.05, lockAspectRatio: true });
  expect(resized.box.width).toBeCloseTo(0.4, 6);
  expect(resized.box.height).toBeCloseTo(0.2, 6);

  const clampedResize = board.resize({ id: signatureId, width: 0.9, height: 0.9, lockAspectRatio: true });
  expect(clampedResize.box.width).toBeCloseTo(0.5, 6);
  expect(clampedResize.box.height).toBeCloseTo(0.25, 6);

  const shrunk = board.resize({ id: signatureId, width: 0.005, height: 0.005 });
  expect(shrunk.box.width).toBe(0.02);
  expect(shrunk.box.height).toBe(0.02);

  const recoloured = board.setInkColour({ id: signatureId, inkColour: "red" });
  expect(recoloured.kind === "signature" && recoloured.inkColour).toBe("red");

  const [wordStamp] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
    payload: {
      kind: "stamp",
      content: createWordStampContent({
        preset: "Approved",
        signerName: "Ada Lovelace",
        now: new Date("2026-12-20T10:00:00.000Z"),
        inkColour: "black",
      }),
    },
  });
  const recolouredStamp = board.setInkColour({ id: wordStamp!.id, inkColour: "blue" });
  expect(
    recolouredStamp.kind === "stamp" &&
      recolouredStamp.content.kind === "word-stamp" &&
      recolouredStamp.content.inkColour,
  ).toBe("blue");

  const [field] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 2 },
    box: { x: 0.78, y: 0.88, width: 0.2, height: 0.1 },
    payload: {
      kind: "empty-signature-field",
      fieldName: "ClientSignature",
      promptLabel: "Sign here",
      required: true,
    },
  });
  board.copy(field!.id);
  const pastedFirst = board.paste();
  const pastedSecond = board.paste({ offset: 0.1 });
  const pastedPageThree = board.paste({ targetPageNumber: 3, offset: 0 });

  expect(pastedFirst.id).not.toBe(field!.id);
  expect(pastedFirst.box).toEqual({ x: 0.8, y: 0.9, width: 0.2, height: 0.1 });
  expect(pastedFirst).toMatchObject({ kind: "empty-signature-field", fieldName: "ClientSignature_2" });
  expect(pastedSecond).toMatchObject({ kind: "empty-signature-field", fieldName: "ClientSignature_3" });
  expect(pastedPageThree).toMatchObject({ kind: "empty-signature-field", fieldName: "ClientSignature_4", pageNumber: 3 });

  board.remove(signatureId);
  expect(board.list().some((item) => item.id === signatureId)).toBe(false);
});

const witnessField = {
  box: { x: 0.3, y: 0.3, width: 0.2, height: 0.08 },
  payload: { kind: "empty-signature-field", fieldName: "Witness", promptLabel: "Witness", required: false },
} as const;

test("placing fields across pages assigns independent names and skips names used elsewhere", () => {
  const board = makeBoard(4);
  board.placeAcrossPages({
    target: { mode: "one", pageNumber: 4 },
    box: witnessField.box,
    payload: { ...witnessField.payload, fieldName: "Witness_2" },
  });
  const fields = board.placeAcrossPages({ ...witnessField, target: { mode: "chosen", expression: "1-3" } });
  expect(fields).toMatchObject([{ fieldName: "Witness" }, { fieldName: "Witness_3" }, { fieldName: "Witness_4" }]);
});

test.each(["1-2", "2-3"])("a field name used on page 1 cannot be reused on pages %s", expression => {
  const board = makeBoard(3);
  const original = board.placeAcrossPages({ ...witnessField, target: { mode: "one", pageNumber: 1 } });
  expect(() => board.placeAcrossPages({ ...witnessField, target: { mode: "chosen", expression } }))
    .toThrow(DuplicateFieldNameError);
  expect(board.list()).toEqual(original);
});

test("invalid IDs, empty paste, and recolouring a picture seal or field fail loudly", () => {
  const board = makeBoard(3);
  expect(() => board.paste()).toThrow(ClipboardEmptyError);
  expect(() => board.move({ id: "missing", x: 0.1, y: 0.1 })).toThrow(PlacementNotFoundError);
  expect(() => board.remove("missing")).toThrow(PlacementNotFoundError);

  const [seal] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.1, y: 0.1, width: 0.15, height: 0.15 },
    payload: {
      kind: "stamp",
      content: { kind: "picture-seal", label: "Company chop", imageAssetId: "seal-1" },
    },
  });
  expect(() => board.setInkColour({ id: seal!.id, inkColour: "red" })).toThrow(
    UnsupportedInkColourError,
  );
  expect(() => board.move({ id: seal!.id, x: Number.NaN, y: 0.2 })).toThrow(RangeError);
  expect(board.list({ pageNumber: 1 })[0]?.box).toEqual({
    x: 0.1,
    y: 0.1,
    width: 0.15,
    height: 0.15,
  });

  const [field] = board.placeAcrossPages({ ...witnessField, target: { mode: "one", pageNumber: 1 } });
  expect(() => board.setInkColour({ id: field!.id, inkColour: "blue" })).toThrow(UnsupportedInkColourError);

  expect(() =>
    board.placeAcrossPages({
      target: { mode: "one", pageNumber: 1 },
      box: { x: 0.9, y: 0.9, width: 0.2, height: 0.2 },
      payload: { kind: "signature", signatureAssetId: "sig-2", inkColour: "black" },
    }),
  ).toThrow(InvalidPlacementBoxError);

  expect(() => board.list({ pageNumber: 4 })).toThrow(InvalidPageSelectionError);
});

test("repeated placement IDs are refused on place and paste without overwriting existing items", () => {
  const ids = ["item-1", "item-1", "item-1"];
  let index = 0;
  const board = createPlacementBoard({
    totalPages: 3,
    nextId: () => ids[index++]!,
  });

  const [original] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
    payload: { kind: "signature", signatureAssetId: "sig-original", inkColour: "black" },
  });
  expect(original?.id).toBe("item-1");

  expect(() =>
    board.placeAcrossPages({
      target: { mode: "one", pageNumber: 2 },
      box: { x: 0.2, y: 0.2, width: 0.2, height: 0.1 },
      payload: { kind: "signature", signatureAssetId: "sig-overwrite", inkColour: "red" },
    }),
  ).toThrow(DuplicatePlacementIdError);

  board.copy("item-1");
  expect(() => board.paste({ targetPageNumber: 2 })).toThrow(DuplicatePlacementIdError);

  expect(board.list()).toEqual([original]);
});

test("placing across pages makes all IDs before changing the board so midway failure leaves nothing placed", () => {
  let calls = 0;
  const board = createPlacementBoard({
    totalPages: 4,
    nextId: () => {
      calls += 1;
      if (calls === 2) throw new Error("id generator failed");
      return `item-${calls}`;
    },
  });

  expect(() =>
    board.placeAcrossPages({
      target: { mode: "chosen", expression: "1-3" },
      box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
      payload: { kind: "initials", signatureAssetId: "init-1", inkColour: "blue" },
    }),
  ).toThrow("id generator failed");

  expect(board.list()).toEqual([]);

  const duplicateBatchBoard = createPlacementBoard({
    totalPages: 4,
    nextId: () => "same-id",
  });
  expect(() =>
    duplicateBatchBoard.placeAcrossPages({
      target: { mode: "chosen", expression: "1-2" },
      box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
      payload: { kind: "initials", signatureAssetId: "init-1", inkColour: "blue" },
    }),
  ).toThrow(DuplicatePlacementIdError);
  expect(duplicateBatchBoard.list()).toEqual([]);
});

test("boxes within edge tolerance are clamped inside [0, 1] page bounds", () => {
  const board = makeBoard(3);
  const [rightEdge] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.8, y: 0.8, width: 0.2 + 5e-10, height: 0.2 + 5e-10 },
    payload: { kind: "signature", signatureAssetId: "sig-edge", inkColour: "black" },
  });
  expect(rightEdge!.box.x).toBeGreaterThanOrEqual(0);
  expect(rightEdge!.box.y).toBeGreaterThanOrEqual(0);
  expect(rightEdge!.box.x + rightEdge!.box.width).toBeLessThanOrEqual(1);
  expect(rightEdge!.box.y + rightEdge!.box.height).toBeLessThanOrEqual(1);

  const [minSizeEdge] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 2 },
    box: { x: 0.98 + 5e-10, y: 0.98 + 5e-10, width: 0.02, height: 0.02 },
    payload: { kind: "initials", signatureAssetId: "init-edge", inkColour: "blue" },
  });
  expect(minSizeEdge!.box.width).toBeGreaterThanOrEqual(0.02);
  expect(minSizeEdge!.box.height).toBeGreaterThanOrEqual(0.02);
  expect(minSizeEdge!.box.x + minSizeEdge!.box.width).toBeLessThanOrEqual(1);
  expect(minSizeEdge!.box.y + minSizeEdge!.box.height).toBeLessThanOrEqual(1);

  const [fullPage] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 3 },
    box: { x: 0, y: 0, width: 1 + 5e-10, height: 1 + 5e-10 },
    payload: { kind: "signature", signatureAssetId: "sig-full", inkColour: "red" },
  });
  expect(fullPage!.box).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});
