import { expect, test, vi } from "vitest";
import type { LoadedPdfDocument, PdfAnnotationRecord } from "../document/pdf-loader.ts";
import { extractPageLinks, validateExternalLinkUrl } from "./links.ts";

function fakeDocument(
  annotations: readonly PdfAnnotationRecord[],
  destinations: Record<string, number | null>,
): LoadedPdfDocument {
  return {
    pageCount: 10,
    async getPage(pageNumber) {
      return {
        pageNumber,
        getViewport: () => ({ width: 100, height: 100, scale: 1, rotation: 0, transform: [1, 0, 0, -1, 0, 100] }),
        render: () => ({ promise: Promise.resolve(), cancel() {} }),
        getTextItems: async () => [],
        getAnnotations: async () => annotations,
      };
    },
    getOutline: async () => [],
    resolveDestinationPageNumber: async (destination) =>
      typeof destination === "string" ? (destinations[destination] ?? null) : null,
    saveBytes: async () => new Uint8Array(),
    destroy: async () => {},
  };
}

test("Rule: unsafe link schemes in PDFs are always refused", async () => {
  const unsafeUrls = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "vbscript:msgbox(1)",
    "blob:https://example.com/123",
    "not a valid url",
  ];
  for (const url of unsafeUrls) {
    expect(validateExternalLinkUrl(url)).toBeNull();
  }

  const document = fakeDocument(
    unsafeUrls.map((url, index) => ({
      id: `unsafe-${index}`,
      subtype: "Link",
      rect: [0, index * 10, 50, index * 10 + 10],
      url,
    })),
    {},
  );

  expect(await extractPageLinks({ document, pageNumber: 1 })).toEqual([]);
});

test("Rule: valid https/http and internal page links resolve accurately", async () => {
  const document = fakeDocument(
    [
      { id: "l1", subtype: "Link", rect: [10, 20, 30, 40], url: "https://example.com/docs?q=1" },
      { id: "l2", subtype: "Link", rect: [1, 2, 3, 4], url: "http://example.org" },
      { id: "l3", subtype: "Link", rect: [5, 6, 7, 8], destination: "chapter-3" },
      { id: "l4", subtype: "Link", rect: [9, 9, 10, 10], destination: "broken-dest" },
      { id: "w1", subtype: "Widget", rect: [0, 0, 10, 10], url: "https://ignored.example" },
    ],
    { "chapter-3": 3, "broken-dest": null },
  );

  expect(await extractPageLinks({ document, pageNumber: 1 })).toEqual([
    { kind: "external", rect: [10, 20, 30, 40], url: "https://example.com/docs?q=1" },
    { kind: "external", rect: [1, 2, 3, 4], url: "http://example.org/" },
    { kind: "internal", rect: [5, 6, 7, 8], targetPageNumber: 3 },
  ]);
});

test("a link destination lookup failure is reported and reaches the caller", async () => {
  const document = fakeDocument([{ id: "link", subtype: "Link", rect: [0, 0, 5, 5], destination: "part" }], {});
  const cause = new Error("Document closed");
  document.resolveDestinationPageNumber = async () => { throw cause; };
  using report = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(extractPageLinks({ document, pageNumber: 1 })).rejects.toBe(cause);
  expect(report).toHaveBeenCalledWith("pdf.destination_resolution_failed", cause);
});
