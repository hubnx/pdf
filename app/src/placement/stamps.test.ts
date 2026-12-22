import { expect, test } from "vitest";
import { createWordStampContent, InvalidStampError } from "./stamps.ts";

test("word stamps populate heading, signer name, date and time deterministically", () => {
  const now = new Date("2026-12-20T09:05:30.000Z");

  const approved = createWordStampContent({
    preset: "Approved",
    signerName: "  Ada Lovelace  ",
    now,
    inkColour: "blue",
  });
  expect(approved).toEqual({
    kind: "word-stamp",
    preset: "Approved",
    heading: "Approved",
    signerName: "Ada Lovelace",
    timestampIso: "2026-12-20T09:05:30.000Z",
    formattedDateTime: "2026-12-20 09:05 UTC",
    inkColour: "blue",
  });

  const draft = createWordStampContent({
    preset: "Draft",
    customHeading: "Ignored when not Custom",
    signerName: "Grace Hopper",
    now,
    inkColour: "black",
  });
  expect(draft.kind === "word-stamp" && draft.heading).toBe("Draft");

  const custom = createWordStampContent({
    preset: "Custom",
    customHeading: "  Received by Legal  ",
    signerName: "Alan Turing",
    now,
    inkColour: "red",
  });
  expect(custom.kind === "word-stamp" && custom.heading).toBe("Received by Legal");
});

test("blank signer name, blank custom heading, or invalid date fails loudly", () => {
  const now = new Date("2026-12-20T09:05:30.000Z");

  expect(() =>
    createWordStampContent({ preset: "Approved", signerName: "   ", now, inkColour: "black" }),
  ).toThrow(InvalidStampError);

  expect(() =>
    createWordStampContent({
      preset: "Custom",
      customHeading: "  ",
      signerName: "Ada Lovelace",
      now,
      inkColour: "red",
    }),
  ).toThrow(InvalidStampError);

  expect(() =>
    createWordStampContent({
      preset: "Draft",
      signerName: "Ada Lovelace",
      now: new Date("not-a-date"),
      inkColour: "blue",
    }),
  ).toThrow(InvalidStampError);
});

test.each(["\u200b", "\u200b \u200f"])("invisible characters (%j) are rejected as signer name or custom heading", (blank) => {
  const now = new Date("2026-12-20T09:05:30.000Z");

  expect(() =>
    createWordStampContent({ preset: "Approved", signerName: blank, now, inkColour: "black" }),
  ).toThrow(InvalidStampError);

  expect(() =>
    createWordStampContent({
      preset: "Custom",
      customHeading: blank,
      signerName: "Ada Lovelace",
      now,
      inkColour: "red",
    }),
  ).toThrow(InvalidStampError);
});
