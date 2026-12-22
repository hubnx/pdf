// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { askOnUse, validateExternalLinkUrl } from "./links.ts";

test.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd", "vbscript:msgbox(1)", "blob:https://example.com/123", "not a valid url"])(
  "Rule: a PDF never opens %s", (url) => expect(validateExternalLinkUrl(url)).toBeNull(),
);

test.each([["https://example.com/docs?q=1", "https://example.com/docs?q=1"], ["http://example.org", "http://example.org/"], ["mailto:ada@example.com", "mailto:ada@example.com"]])(
  "Rule: a web page or an email address can be opened: %s", (url, opened) => expect(validateExternalLinkUrl(url)).toBe(opened),
);

test("Rule: a link asks first whether it's clicked with the main button or the middle one, and can't be dragged onto the browser's tabs", () => {
  const link = document.createElement("a");
  link.href = "https://example.com/";
  const ask = vi.fn();
  askOnUse(link, ask);
  const use = (type: string, button: number) => {
    const event = new MouseEvent(type, { button, cancelable: true });
    link.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(use("click", 0)).toBe(true);
  expect(use("auxclick", 1)).toBe(true);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(use("auxclick", 2)).toBe(false);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(link.draggable).toBe(false);
});
