// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import {
  ClipboardWriteFailedError, type ClipboardWriter, copySelectedText, renderAccessibleTextLayer,
} from "./text-selection.ts";

test("accessible text layer preserves reading order and ARIA region label", () => {
  const container = document.createElement("div");
  container.textContent = "Old page";
  const textItems = [
    { text: "First", hasEOL: false, transform: [12, 0, 0, 12, 10, 80], width: 30, height: 12 },
    { text: "line", hasEOL: true, transform: [12, 0, 0, 12, 44, 80], width: 20, height: 12 },
    { text: "Next", hasEOL: true, transform: [12, 0, 0, 12, 10, 60], width: 24, height: 12 },
  ];
  renderAccessibleTextLayer({ container, pageNumber: 3, textItems, pageHeight: 100, scale: 2 });
  expect(container.getAttribute("role")).toBe("region");
  expect(container.getAttribute("aria-label")).toBe("Page 3 text");
  expect(container.textContent).toBe("First line\nNext\n");
  const spans = container.querySelectorAll("span");
  expect(spans).toHaveLength(3);
  expect(spans[0]?.style).toMatchObject({ position: "absolute", left: "20px", top: "40px", whiteSpace: "pre" });
  expect(spans[2]?.style.top).toBe("80px");
  document.body.append(container);
  const selection = document.getSelection()!;
  selection.selectAllChildren(container);
  expect(selection.toString()).toBe("First line\nNext\n");
  selection.removeAllRanges();
  container.remove();
});

test("copySelectedText writes non-empty selection and fails loudly on clipboard denial", async () => {
  const clipboard = { writeText: vi.fn<ClipboardWriter["writeText"]>().mockResolvedValue(undefined) };
  for (const selection of [null, ""]) {
    expect(await copySelectedText({ selection, clipboard })).toEqual({ copied: false, characterCount: 0 });
  }
  expect(clipboard.writeText).not.toHaveBeenCalled();
  const selection = "First line\nNext\n";
  expect(await copySelectedText({ selection, clipboard })).toEqual({ copied: true, characterCount: 16 });
  expect(clipboard.writeText).toHaveBeenCalledWith(selection);
  const cause = new DOMException("Denied", "NotAllowedError");
  clipboard.writeText.mockRejectedValueOnce(cause);
  const failure = copySelectedText({ selection, clipboard });
  await expect(failure).rejects.toThrow(ClipboardWriteFailedError);
  await expect(failure).rejects.toMatchObject({ cause });
});
