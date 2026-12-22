import { expect, test } from "vitest";
import { validateExternalLinkUrl } from "./links.ts";

test.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd", "vbscript:msgbox(1)", "blob:https://example.com/123", "not a valid url"])(
  "Rule: a PDF never opens %s", (url) => expect(validateExternalLinkUrl(url)).toBeNull(),
);

test.each([["https://example.com/docs?q=1", "https://example.com/docs?q=1"], ["http://example.org", "http://example.org/"], ["mailto:ada@example.com", "mailto:ada@example.com"]])(
  "Rule: a web page or an email address can be opened: %s", (url, opened) => expect(validateExternalLinkUrl(url)).toBe(opened),
);
