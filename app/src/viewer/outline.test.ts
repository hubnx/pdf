// @vitest-environment happy-dom
import { expect, test } from "vitest";
import type { LoadedPdfDocument, PdfOutlineNode } from "../document/pdf-loader.ts";
import { loadDocumentOutline, renderOutlineTree, type ResolvedOutlineItem } from "./outline.ts";

function fakeOutlineDocument(
  nodes: readonly PdfOutlineNode[],
  destinations: Record<string, number | null>,
): LoadedPdfDocument {
  return {
    pageCount: 20,
    getPage: async () => { throw new Error("not used"); },
    getOutline: async () => nodes,
    resolveDestinationPageNumber: async (destination) =>
      typeof destination === "string" ? (destinations[destination] ?? null) : null,
    saveBytes: async () => new Uint8Array(),
    destroy: async () => {},
  };
}

function pressKey(target: HTMLElement, key: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

test("Rule: nested outline resolves destinations to 1-based page numbers", async () => {
  const document = fakeOutlineDocument(
    [
      {
        title: "Part 1",
        destination: "part-1",
        url: null,
        items: [
          { title: "Section 1.1", destination: "sec-1-1", url: null, items: [] },
          { title: "Unsafe link", destination: null, url: "javascript:alert(1)", items: [] },
        ],
      },
      { title: "Docs", destination: null, url: "https://example.com/guide", items: [] },
      { title: "Broken", destination: "missing", url: null, items: [] },
    ],
    { "part-1": 1, "sec-1-1": 4, missing: null },
  );

  expect(await loadDocumentOutline({ document })).toEqual([
    {
      id: "outline-0",
      title: "Part 1",
      pageNumber: 1,
      externalUrl: null,
      children: [
        { id: "outline-0-0", title: "Section 1.1", pageNumber: 4, externalUrl: null, children: [] },
        { id: "outline-0-1", title: "Unsafe link", pageNumber: null, externalUrl: null, children: [] },
      ],
    },
    { id: "outline-1", title: "Docs", pageNumber: null, externalUrl: "https://example.com/guide", children: [] },
    { id: "outline-2", title: "Broken", pageNumber: null, externalUrl: null, children: [] },
  ]);
});

test("Rule: outline tree supports keyboard-only navigation", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const selectedPages: number[] = [];
  const openedUrls: string[] = [];

  const items: readonly ResolvedOutlineItem[] = [
    {
      id: "ch1",
      title: "Chapter 1",
      pageNumber: 1,
      externalUrl: null,
      children: [
        { id: "ch1-1", title: "Section 1.1", pageNumber: 3, externalUrl: null, children: [] },
      ],
    },
    { id: "ch2", title: "Chapter 2", pageNumber: 8, externalUrl: null, children: [] },
    { id: "ext", title: "Reference", pageNumber: null, externalUrl: "https://example.com/", children: [] },
  ];

  const handle = renderOutlineTree({
    container,
    items,
    onSelectPage: (pageNumber) => selectedPages.push(pageNumber),
    onOpenExternalUrl: (url) => openedUrls.push(url),
  });

  const tree = container.querySelector<HTMLElement>('[role="tree"]');
  expect(tree).not.toBeNull();
  const chapter1 = container.querySelector<HTMLElement>('[data-outline-id="ch1"]')!;
  const section11 = container.querySelector<HTMLElement>('[data-outline-id="ch1-1"]')!;
  const chapter2 = container.querySelector<HTMLElement>('[data-outline-id="ch2"]')!;

  expect(chapter1.getAttribute("aria-expanded")).toBe("false");
  chapter1.focus();

  // Expand Chapter 1, then descend to Section 1.1 and activate it.
  pressKey(chapter1, "ArrowRight");
  expect(chapter1.getAttribute("aria-expanded")).toBe("true");
  pressKey(chapter1, "ArrowRight");
  expect(document.activeElement).toBe(section11);
  pressKey(section11, "Enter");
  expect(selectedPages).toEqual([3]);

  // Ascend to Chapter 1, collapse it, then move down to Chapter 2 and activate with Space.
  pressKey(section11, "ArrowLeft");
  expect(document.activeElement).toBe(chapter1);
  pressKey(chapter1, "ArrowLeft");
  expect(chapter1.getAttribute("aria-expanded")).toBe("false");
  pressKey(chapter1, "ArrowDown");
  expect(document.activeElement).toBe(chapter2);
  pressKey(chapter2, " ");
  expect(selectedPages).toEqual([3, 8]);

  // Move down to external link and activate, then move up back to Chapter 2.
  pressKey(chapter2, "ArrowDown");
  pressKey(document.activeElement as HTMLElement, "Enter");
  expect(openedUrls).toEqual(["https://example.com/"]);
  pressKey(document.activeElement as HTMLElement, "ArrowUp");
  expect(document.activeElement).toBe(chapter2);

  handle.destroy();
  expect(container.querySelector('[role="tree"]')).toBeNull();
  container.remove();
});
