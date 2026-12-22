import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createWordStampContent } from "../placement/stamps.ts";
import { createStampFormatter } from "./format.ts";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2030-01-01T00:00:00Z"), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const instant = new Date("2026-12-20T17:05:30.123Z");

function wordStamp(now = instant) {
  const stamp = createWordStampContent({
    preset: "Custom",
    customHeading: "Received by Legal",
    signerName: "Ada Lovelace",
    now,
    inkColour: "blue",
  });
  if (stamp.kind !== "word-stamp") throw new Error("Expected a word stamp");
  return stamp;
}

test.each([
  { locale: "en-US", hour12: true },
  { locale: "en-GB", hour12: false },
])("$locale uses its local date order and hour cycle", ({ locale, hour12 }) => {
  const format = createStampFormatter({ locale, timeZone: "UTC" });
  const expected = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC", dateStyle: "medium", timeStyle: "short", hour12,
  });
  expect(format(wordStamp()).formattedDateTime).toBe(expected.format(instant));
});

test("Los Angeles shows the previous local day at the winter and summer offsets", () => {
  const format = createStampFormatter({ locale: "en-GB", timeZone: "America/Los_Angeles" });
  const expected = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", dateStyle: "medium", timeStyle: "short",
  });
  const winter = wordStamp(new Date("2026-01-01T00:15:00Z"));
  const summer = wordStamp(new Date("2026-07-01T00:15:00Z"));
  expect(format(winter).formattedDateTime).toBe(expected.format(new Date("2025-12-31T16:15:00Z")));
  expect(format(summer).formattedDateTime).toBe(expected.format(new Date("2026-06-30T17:15:00Z")));
});

test("Persian stamps follow the locale's calendar and digits", () => {
  const format = createStampFormatter({ locale: "fa-IR", timeZone: "Asia/Tehran" });
  const expected = new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short",
  });
  expect(format(wordStamp()).formattedDateTime).toBe(expected.format(instant));
});

test("omitting locale and zone uses the platform defaults for the recorded instant", () => {
  const expected = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const format = createStampFormatter();
  expect(format(wordStamp()).formattedDateTime).toBe(expected.format(instant));
});

test.each(["short", "medium", "long"] as const)(
  "the %s date style changes only the displayed time on a new copy",
  (dateStyle) => {
    const stamp = wordStamp();
    const original = { ...stamp };
    const format = createStampFormatter({ locale: "en-US", timeZone: "UTC", dateStyle });
    const expected = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC", dateStyle, timeStyle: "short",
    });
    const formatted = format(stamp);
    expect(formatted).not.toBe(stamp);
    expect(stamp).toEqual(original);
    expect(formatted).toEqual({ ...original, formattedDateTime: expected.format(instant) });
  },
);

test("an unknown time zone is refused", () => {
  expect(() => createStampFormatter({ timeZone: "America/Unknown" })).toThrow(RangeError);
});

test("invalid locale syntax is refused", () => {
  expect(() => createStampFormatter({ locale: "en_US" })).toThrow(RangeError);
});

test("an invalid instant fails even when the display text is valid", () => {
  const format = createStampFormatter();
  expect(() => format({ ...wordStamp(), timestampIso: "invalid" })).toThrow(RangeError);
});
