import { expect, test } from "vitest";
import { dateChoices, writeDate } from "./dates.ts";

// Late in the evening here, already the next day in UTC: a form wants the day it is here.
const date = new Date(2026, 11, 5, 23, 30);

test("offers the date as people here write it first, and each look once", () => {
  expect(dateChoices({ date, locale: "en-US" })).toEqual([
    { style: "local", text: "12/05/2026" },
    { style: "medium", text: "Dec 5, 2026" },
    { style: "long", text: "December 5, 2026" },
    { style: "iso", text: "2026-12-05" },
    { style: "day-first", text: "05/12/2026" },
  ]);
  expect(dateChoices({ date, locale: "de-DE" }).map(({ text }) => text)).toEqual([
    "05.12.2026", "5. Dezember 2026", "2026-12-05", "12/05/2026", "05/12/2026",
  ]);
});

test("writes a chosen style on another day", () => {
  expect(writeDate({ date: new Date(2027, 0, 31), style: "day-first" })).toBe("31/01/2027");
  expect(writeDate({ date: new Date(2027, 0, 31), style: "iso" })).toBe("2027-01-31");
});
