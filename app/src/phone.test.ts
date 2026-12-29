// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { phoneOf } from "./phone.ts";

const cases = [["ios", "ios"], ["android", "android"], ["other", null], [undefined, null]] as const;
test.each(cases)("phoneOf recognises only the two app markers (%s)", (kind, expected) => {
  const page = document.implementation.createHTMLDocument();
  if (kind) page.documentElement.dataset.phone = kind;
  expect(phoneOf(page)).toBe(expected);
});
