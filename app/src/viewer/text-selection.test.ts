// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import {
  ClipboardWriteFailedError, type ClipboardWriter, copySelectedText, renderAccessibleTextLayer, textRuns,
} from "./text-selection.ts";

test("accessible text layer preserves reading order and ARIA region label", () => {
  const container = document.createElement("div");
  container.textContent = "Old page";
  const textItems = [
    { text: "First", hasEOL: false, transform: [12, 0, 0, 12, 10, 80], width: 30, height: 12 },
    { text: "line", hasEOL: true, transform: [12, 0, 0, 12, 44, 80], width: 20, height: 12 },
    { text: "Next", hasEOL: true, transform: [12, 0, 0, 12, 10, 60], width: 24, height: 12 },
  ];
  const viewport = { width: 200, height: 200, scale: 2, rotation: 0, transform: [2, 0, 0, -2, 0, 200] };
  renderAccessibleTextLayer({ container, pageNumber: 3, textItems, viewport });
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

test("text baselines follow the cropped page viewport and each item's own rotation", () => {
  const container = document.createElement("div");
  // Crop origin (10, 20), rotated 90 degrees at double size.
  const viewport = { width: 400, height: 200, scale: 2, rotation: 90, transform: [0, 2, 2, 0, -40, -20] };
  const textItems = [
    { text: "Down", hasEOL: true, transform: [12, 0, 0, 12, 30, 80], width: 30, height: 12 },
    { text: "Across", hasEOL: true, transform: [0, 12, -12, 0, 50, 60], width: 42, height: 12 },
  ];
  renderAccessibleTextLayer({ container, pageNumber: 1, textItems, viewport });
  const [down, across] = container.querySelectorAll("span");
  expect(down!.style).toMatchObject({ left: "120px", top: "40px" });
  expect(down!.style.transform).toContain(`rotate(${Math.PI / 2}rad)`);
  expect(across!.style).toMatchObject({ left: "80px", top: "80px" });
  expect(across!.style.transform).toContain("rotate(0rad)");
});

test.each([
  { name: "vertical", axis: [0, 10], step: [10, 20] },
  { name: "diagonal", axis: [6, 8], step: [12, 16] },
  { name: "overlapping", axis: [10, 0], step: [15, 0] },
] as const)("only a positive gap along the baseline separates $name fragments", ({ axis, step }) => {
  const [axisX, axisY] = axis;
  const item = (text: string, x: number, y: number) => ({
    text, hasEOL: false, transform: [axisX, axisY, -axisY, axisX, x, y], width: 20, height: 10,
  });
  const items = [item("In", 0, 0), item("voice", step[0], step[1]), item("total", 5 * axisX, 5 * axisY)];
  expect(Array.from(textRuns(items), run => run.text).join("")).toBe("Invoice total");
});
