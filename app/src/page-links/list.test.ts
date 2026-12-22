// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import type { LoadedPdfDocument, PdfAnnotationRecord } from "../document/pdf-loader.ts";
import { extractPageLinks } from "../viewer/links.ts";
import { renderPageLinks } from "./list.ts";

function pageLinks() {
  const annotations: PdfAnnotationRecord[] = [
    { id: "chapter", subtype: "Link", rect: [0, 0, 10, 10], destination: "chapter" },
    { id: "file", subtype: "Link", rect: [0, 10, 10, 20], url: "file:///private" },
    { id: "site", subtype: "Link", rect: [0, 20, 10, 30], url: "https://example.org" },
    { id: "field", subtype: "Widget", rect: [0, 30, 10, 40], url: "https://ignored.example" },
    { id: "index", subtype: "Link", rect: [0, 40, 10, 50], destination: "index" },
  ];
  const document: LoadedPdfDocument = {
    pageCount: 8,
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
    resolveDestinationPageNumber: async destination => destination === "chapter" ? 3 : 8,
    saveBytes: async () => new Uint8Array(),
    destroy: async () => {},
  };
  return extractPageLinks({ document, pageNumber: 1 });
}

function listOptions() {
  return {
    container: document.createElement("form"),
    labels: {
      list: "Links on page 1",
      page: (pageNumber: number) => `Go to page ${pageNumber}`,
      external: (url: string) => `Review ${url}`,
    },
    onSelectPage: vi.fn(),
    onRequestExternal: vi.fn(),
  };
}

test("the labelled list keeps extracted links in order with distinct destination names", async () => {
  const options = listOptions();
  renderPageLinks({ ...options, links: await pageLinks() });

  const list = options.container.querySelector("ul")!;
  expect(list.getAttribute("aria-label")).toBe(options.labels.list);
  expect(list.children).toHaveLength(3);
  const buttons = list.querySelectorAll("li > button");
  expect(Array.from(buttons, button => button.textContent)).toEqual([
    "Go to page 3", "Review https://example.org/", "Go to page 8",
  ]);
});

test("native buttons are tabbable in document order and never submit a surrounding form", async ({ onTestFinished }) => {
  const options = listOptions();
  const form = options.container;
  const submit = vi.fn((event: Event) => event.preventDefault());
  form.addEventListener("submit", submit);
  document.body.append(form);
  onTestFinished(() => form.remove());

  renderPageLinks({ ...options, links: await pageLinks() });
  const buttons = form.querySelectorAll("button");
  expect(buttons).toHaveLength(3);
  for (const button of buttons) {
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expect(button.type).toBe("button");
    expect(button.tabIndex).toBe(0);
    expect(button.disabled).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
    button.click();
  }
  expect(submit).not.toHaveBeenCalled();
});

test("each click dispatches once and external requests cannot navigate", async ({ onTestFinished }) => {
  const options = listOptions();
  const { container, onSelectPage, onRequestExternal } = options;
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  onTestFinished(() => open.mockRestore());
  const initialUrl = window.location.href;
  renderPageLinks({ ...options, links: await pageLinks() });
  expect(container.querySelector("a, [href]")).toBeNull();
  const buttons = container.querySelectorAll("button");

  buttons[0]!.click();
  expect(onSelectPage.mock.calls).toEqual([[3]]);
  expect(onRequestExternal).not.toHaveBeenCalled();

  buttons[1]!.click();
  expect(onSelectPage.mock.calls).toEqual([[3]]);
  expect(onRequestExternal.mock.calls).toEqual([["https://example.org/"]]);
  expect(open).not.toHaveBeenCalled();
  expect(window.location.href).toBe(initialUrl);

  buttons[2]!.click();
  expect(onSelectPage.mock.calls).toEqual([[3], [8]]);
  expect(onRequestExternal).toHaveBeenCalledTimes(1);
});

test("markup in a destination label stays literal text", async () => {
  const options = listOptions();
  options.labels.external = url => `<strong>${url}</strong>`;
  renderPageLinks({ ...options, links: await pageLinks() });
  const button = options.container.querySelectorAll("button")[1]!;
  expect(button.textContent).toBe("<strong>https://example.org/</strong>");
  expect(button.childElementCount).toBe(0);
});

test("an empty page adds nothing and leaves existing content alone", () => {
  const options = listOptions();
  const sibling = document.createElement("p");
  options.container.append(sibling);
  const handle = renderPageLinks({ ...options, links: [] });
  expect([...options.container.childNodes]).toEqual([sibling]);
  handle.destroy();
  expect([...options.container.childNodes]).toEqual([sibling]);
});

test("destroy twice removes only this list and silences retained buttons", async () => {
  const options = listOptions();
  const sibling = document.createElement("ul");
  options.container.append(sibling);
  const handle = renderPageLinks({ ...options, links: await pageLinks() });
  expect(options.container.firstChild).toBe(sibling);
  const buttons = options.container.querySelectorAll("button");
  expect(buttons).toHaveLength(3);

  handle.destroy();
  handle.destroy();
  expect([...options.container.childNodes]).toEqual([sibling]);
  for (const button of buttons) button.click();
  expect(options.onSelectPage).not.toHaveBeenCalled();
  expect(options.onRequestExternal).not.toHaveBeenCalled();
});
