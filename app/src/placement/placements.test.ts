import { expect, test } from "vitest";
import { InvalidPageSelectionError } from "./page-selection.ts";
import {
  ClipboardEmptyError,
  createPlacementBoard,
  DuplicateFieldNameError,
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
  expect(pastedFirst.kind === "empty-signature-field" && pastedFirst.fieldName).toBe(
    "ClientSignature_2",
  );
  expect(pastedSecond.kind === "empty-signature-field" && pastedSecond.fieldName).toBe(
    "ClientSignature_3",
  );
  expect(pastedPageThree.pageNumber).toBe(3);
  expect(pastedPageThree.kind === "empty-signature-field" && pastedPageThree.fieldName).toBe(
    "ClientSignature_2",
  );

  board.remove(signatureId);
  expect(board.list().some((item) => item.id === signatureId)).toBe(false);
});

test("invalid IDs, empty paste, duplicate fields, and recolouring a picture seal fail loudly", () => {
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

  const [field] = board.placeAcrossPages({
    target: { mode: "one", pageNumber: 1 },
    box: { x: 0.3, y: 0.3, width: 0.2, height: 0.08 },
    payload: {
      kind: "empty-signature-field",
      fieldName: "Witness",
      promptLabel: "Witness",
      required: false,
    },
  });
  expect(() => board.setInkColour({ id: field!.id, inkColour: "blue" })).toThrow(
    UnsupportedInkColourError,
  );
  expect(() =>
    board.placeAcrossPages({
      target: { mode: "chosen", expression: "1-2" },
      box: { x: 0.3, y: 0.5, width: 0.2, height: 0.08 },
      payload: {
        kind: "empty-signature-field",
        fieldName: "Witness",
        promptLabel: "Witness",
        required: false,
      },
    }),
  ).toThrow(DuplicateFieldNameError);
  expect(board.list({ pageNumber: 2 })).toEqual([]);

  expect(() =>
    board.placeAcrossPages({
      target: { mode: "one", pageNumber: 1 },
      box: { x: 0.9, y: 0.9, width: 0.2, height: 0.2 },
      payload: { kind: "signature", signatureAssetId: "sig-2", inkColour: "black" },
    }),
  ).toThrow(InvalidPlacementBoxError);

  expect(() => board.list({ pageNumber: 4 })).toThrow(InvalidPageSelectionError);
});
