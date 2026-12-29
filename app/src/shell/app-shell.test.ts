// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Window as TestWindow } from "happy-dom";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import viteConfig from "../../vite.config.ts";
import { bootApp } from "../main.ts";
import { askBeforeClosing } from "../reader/close-dialog.ts";
import * as reader from "../reader/reader.ts";
import { makeToolbar } from "../reader/toolbar.ts";
import { defaultSettings, resetSettings, saveSettings } from "../settings/settings.ts";
import { words } from "../words.ts";
import { mountAppShell, type AppShell } from "./app-shell.ts";
import { makeIcon } from "./icons.ts";
import { createRecentFilesStore, recentFilesStorageKey, type RecentFileEntry } from "./recent-files.ts";

const fixedLastModified = 1_766_232_000_000;
let activeShell: AppShell | null = null;

afterEach(() => {
  activeShell?.destroy();
  activeShell = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function fixtureFile(name: string, type = "application/pdf", content = "%PDF-1.7"): File {
  return new File([content], name, { type, lastModified: fixedLastModified });
}

function fixtureRecent(id: string, name: string, openedAtIso = "2026-12-20T12:00:00.000Z"): RecentFileEntry {
  return { id, name, openedAtIso, sizeBytes: 1024 };
}

function dispatchDrop(dropZone: HTMLElement, file: File): void {
  const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, "dataTransfer", { value: { files: [file] } });
  dropZone.dispatchEvent(dropEvent);
}

function mount(initialRecent: RecentFileEntry[] = []) {
  const container = document.createElement("div");
  document.body.append(container);
  const items = new Map<string, string>();
  if (initialRecent.length > 0) items.set(recentFilesStorageKey, JSON.stringify(initialRecent));
  const recentFiles = createRecentFilesStore({
    storage: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) },
    locks: undefined,
  });
  const onOpenFile = vi.fn();
  const onOpenRecent = vi.fn();
  const onThemeChange = vi.fn();
  const shell = mountAppShell({
    container,
    recentFiles,
    mayClose: async () => true,
    onOpenFile: file => onOpenFile(file),
    onDocumentProblem: vi.fn(),
    onOpenRecent,
    onBackToStart: () => shell.showStart(),
    onThemeChange,
    initialThemePreference: "light",
  });
  activeShell = shell;
  return { container, recentFiles, shell, onOpenFile, onOpenRecent, onThemeChange };
}

function fakeStorage(initial?: Record<string, string>): Storage {
  const items = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() { return items.size; },
    key: (index) => Array.from(items.keys())[index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
    clear: () => { items.clear(); },
  };
}

test("Rule: start screen renders words.ts copy, skip link without HTML duplication, non-focusable file input, and Vite strictPort", () => {
  expect(Object.isFrozen(words)).toBe(true);
  expect(Object.isFrozen(words.start)).toBe(true);

  const { container } = mount();
  expect(container.querySelector("main h1")?.textContent).toBe("Fill in and sign a PDF");
  expect(container.querySelector(".drop-prompt")?.textContent).toBe("Drop a PDF here, or open one from this device.");
  expect(container.querySelector(".drop-zone + p")?.textContent).toBe("Your PDF stays on this device. Nothing is uploaded.");
  const visibleText = container.textContent ?? "";
  for (const phrase of [
    words.skipToContent,
    words.appTitle,
    words.start.dropPrompt,
    words.start.openButton,
    words.start.title,
    words.start.privacy,
    words.theme.label,
    words.theme.light,
    words.theme.dark,
    words.theme.system,
  ]) {
    expect(visibleText.split(phrase).length - 1).toBe(1);
  }

  expect(container.querySelector<HTMLAnchorElement>(".skip-link")?.getAttribute("href")).toBe("#main-content");
  const indexHtml = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");
  expect(indexHtml).not.toContain(words.skipToContent);
  expect((viteConfig as { server?: { port?: number; strictPort?: boolean } }).server).toEqual({
    port: 4190,
    strictPort: true,
  });

  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(fileInput.accept).toBe("application/pdf,.pdf");
  expect(fileInput.tabIndex).toBe(-1);
  expect(fileInput.hidden).toBe(true);
  expect(fileInput.getAttribute("aria-hidden")).toBe("true");
  const inputClick = vi.spyOn(fileInput, "click");
  container.querySelector<HTMLButtonElement>(".button-primary")?.click();
  expect(inputClick).toHaveBeenCalledTimes(1);
});

test("Rule: only a browser with Apple's touch callout gets maximum-scale at startup", () => {
  const viewport = document.createElement("meta");
  viewport.name = "viewport";
  document.head.append(viewport);
  const supports = vi.fn();
  vi.stubGlobal("CSS", { supports });
  onTestFinished(() => { viewport.remove(); vi.unstubAllGlobals(); });
  for (const apple of [false, true]) {
    viewport.content = "width=device-width, initial-scale=1.0";
    supports.mockReset().mockReturnValue(apple);
    const shell = bootApp({ container: document.createElement("div") });
    shell.destroy();
    expect(supports.mock.calls).toEqual([["-webkit-touch-callout", "none"]]);
    expect(viewport.content).toBe("width=device-width, initial-scale=1.0" + (apple ? ", maximum-scale=1" : ""));
  }
});

test("Back keeps the answers in the open PDF until the person confirms closing it", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const answer = document.createElement("input");
  const close = vi.fn(() => answer.remove());
  vi.spyOn(reader, "createReader").mockImplementation(({ container }) => ({
    showProblem: vi.fn(),
    async mayClose() {
      return !answer.value || await askBeforeClosing({ ownerDocument: document, fileName: "form.pdf" }) === "close";
    },
    async open() { container.append(answer); return { status: "open" }; },
    close,
  }));
  activeShell = bootApp({ container, browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: fakeStorage() } });
  dispatchDrop(container.querySelector<HTMLElement>(".drop-zone")!, fixtureFile("form.pdf"));
  await vi.waitFor(() => expect(answer.isConnected).toBe(true), { timeout: 10_000 });
  answer.value = "My answer";
  answer.dispatchEvent(new Event("input", { bubbles: true }));
  const back = container.querySelector<HTMLButtonElement>("header button")!;
  const footer = container.querySelector("footer")!;
  back.click();
  expect(close).not.toHaveBeenCalled();
  const question = document.querySelector("dialog[open]")!;
  expect(question.textContent).toContain(words.reader.close.prompt("form.pdf"));
  expect(question.textContent).toContain(words.reader.close.title);
  const cancel = question.querySelector("button")!;
  expect(cancel.textContent).toBe(words.reader.close.choices["keep-working"]);
  cancel.click();
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(close).not.toHaveBeenCalled();
  expect(footer.hidden).toBe(true);
  expect(activeShell.getViewportElement().querySelector("input")?.value).toBe("My answer");
  back.click();
  const discard = document.querySelectorAll<HTMLButtonElement>("dialog[open] button")[1]!;
  expect(discard.textContent).toBe(words.reader.close.choices.close);
  discard.click();
  await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(answer.isConnected).toBe(false);
  expect(footer.hidden).toBe(false);
  expect(document.activeElement).toBe(container.querySelector(".shell-start"));
});

test.each(["recent-open", "recent-remove"])("refreshing Recent files keeps focus on the same file and action (%s)", async (action) => {
  const older = fixtureRecent("older", "form.pdf");
  const { container, shell, recentFiles } = mount([older]);
  const buttons = () => container.querySelectorAll<HTMLButtonElement>(`.${action}`);
  buttons()[0]!.focus();
  await recentFiles.record(fixtureRecent("newer", "form.pdf"));
  shell.refreshRecentFiles();
  expect(buttons()).toHaveLength(2);
  expect(document.activeElement).toBe(buttons()[1]);
  await recentFiles.remove(older.id);
  shell.refreshRecentFiles();
  expect(buttons()).toHaveLength(1);
  expect(document.activeElement).toBe(container.querySelector(".button-primary"));
});

test.each(["before Back", "after Back"])("the first PDF recorded %s reveals Recent files and removing it hides the list", async (timing) => {
  const container = document.createElement("div");
  document.body.append(container);
  const storage = fakeStorage();
  vi.spyOn(reader, "createReader").mockReturnValue({ open: async () => ({ status: "open" }), mayClose: async () => true, showProblem: vi.fn(), close: vi.fn() });
  let waitingForLock = false;
  let release!: () => void;
  const unlocked = new Promise<void>((resolve) => { release = resolve; });
  const request = async <T>(name: string, write: () => T): Promise<Awaited<T>> => {
    if (name === recentFilesStorageKey) {
      waitingForLock = true;
      await unlocked;
    }
    return await write();
  };
  activeShell = bootApp({
    container,
    browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: storage, navigator: { locks: { request } } },
  });
  const section = container.querySelector<HTMLElement>(".recent-section")!;
  expect(section.hidden).toBe(true);
  dispatchDrop(container.querySelector<HTMLElement>(".drop-zone")!, fixtureFile("contract.pdf"));
  const back = container.querySelector<HTMLButtonElement>("header button")!;
  await vi.waitFor(() => expect(waitingForLock).toBe(true), { timeout: 10_000 });
  expect(back.hidden).toBe(false);
  if (timing === "after Back") {
    back.click();
    await vi.waitFor(() => expect(back.hidden).toBe(true), { timeout: 10_000 });
    expect(section.hidden).toBe(true);
  }
  release();
  await vi.waitFor(() => expect(storage.getItem(recentFilesStorageKey)).toContain("contract.pdf"), { timeout: 10_000 });
  if (timing === "before Back") {
    back.click();
    await vi.waitFor(() => expect(back.hidden).toBe(true), { timeout: 10_000 });
  }
  expect(section.hidden).toBe(false);
  expect(section.querySelector("h2")?.textContent).toBe(words.start.recentHeading);
  expect(section.querySelector(".recent-open")?.textContent).toBe("contract.pdf");
  const remove = section.querySelector<HTMLButtonElement>(".recent-remove")!;
  remove.focus();
  remove.click();
  await vi.waitFor(() => {
    expect(storage.getItem(recentFilesStorageKey)).toBe("[]");
    expect(section.hidden).toBe(true);
    expect(document.activeElement).toBe(container.querySelector(".button-primary"));
  }, { timeout: 10_000 });
});

test("the product link opens a separate tab only while editing a PDF", () => {
  styleShell(640, 460);
  const { container, shell } = mount();
  const link = container.querySelector<HTMLAnchorElement>("header a")!;
  expect(link.target).toBe("");
  shell.showDocument({ fileName: "answers.pdf" });
  expect(getComputedStyle(link).display).toBe("inline-flex");
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  shell.showStart();
  expect(link.target).toBe("");
});

function styleShell(width: number, height: number) {
  const viewport = (window as unknown as TestWindow).happyDOM;
  const original = { width: window.innerWidth, height: window.innerHeight };
  viewport.setViewport({ width, height });
  const style = document.createElement("style");
  style.textContent = readFileSync(resolve(import.meta.dirname, "app-shell.css"), "utf8")
    + readFileSync(resolve(import.meta.dirname, "../reader/reader.css"), "utf8");
  document.head.append(style);
  onTestFinished(() => { style.remove(); viewport.setViewport(original); });
}

test("at 320px the zoom can shrink and Share and Save can wrap after it", () => {
  styleShell(320, 460);
  const { toolbar } = makeToolbar({ ownerDocument: document, pageCount: 20, getView: () => { throw new Error(); }, onSave() {}, onShare() {} });
  document.body.append(toolbar);
  const zoom = toolbar.querySelector("select")!;
  expect(getComputedStyle(toolbar).flexWrap).toBe("wrap");
  expect(getComputedStyle(zoom.parentElement!).minWidth).toBe("0");
  expect(getComputedStyle(zoom).minWidth).toBe("0");
  expect([...toolbar.children].slice(2).map(button => button.textContent)).toEqual(["Share", "Save PDF"]);
});

test.each([320, 640])("the reader row grows with its contents and reserves space for pages at %i px", (width) => {
  styleShell(width, 460);
  const { shell } = mount();
  shell.showDocument({ fileName: "damaged.pdf" });
  const viewport = shell.getViewportElement();
  const pages = document.createElement("div");
  pages.className = "reader-pages";
  viewport.append(pages);
  expect(getComputedStyle(pages).minHeight).toBe("128px");
  expect(getComputedStyle(viewport).minHeight).toBe("min-content");
  expect(getComputedStyle(viewport.parentElement!).gridTemplateRows).toBe(width < 640 ? "1fr auto" : "1fr");
});

test.each([320, 639, 640])("the header fits a long filename at %i px and hides the product below 640 px only on a document", (width) => {
  styleShell(width, 460);
  const { container, shell } = mount();
  const header = container.querySelector("header")!;
  const link = header.querySelector("a")!;
  expect(link.href).toBe("https://pdf.hubnx.com/");
  expect(link.textContent).toBe(words.appTitle);
  const icon = link.querySelector("img")!;
  expect(icon.getAttribute("src")).toBe(`${import.meta.env.BASE_URL}favicon.svg`);
  expect([icon.alt, icon.width, icon.height]).toEqual(["", 28, 28]);
  const back = header.querySelector("button")!;
  const heading = header.querySelector("h1")!;
  expect(back.hidden).toBe(true);
  expect(heading.hidden).toBe(true);
  const fileName = "a".repeat(200) + ".pdf";
  shell.showDocument({ fileName });
  expect([...header.children]).toEqual([back, link, heading]);
  expect(back.hidden).toBe(false);
  expect(document.activeElement).toBe(back);
  expect(back.textContent).toBe("Back");
  expect(back.querySelector("svg")).not.toBeNull();
  expect(heading.hidden).toBe(false);
  expect(heading.textContent).toBe(fileName);
  expect(getComputedStyle(link).display).toBe(width < 640 ? "none" : "inline-flex");
  expect(getComputedStyle(heading)).toMatchObject({ minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
  shell.showStart();
  expect(getComputedStyle(link).display).toBe("inline-flex");
});

test("the footer links and theme choice are available only on the start screen", async () => {
  const { container, shell } = mount();
  const footer = container.querySelector("footer")!;
  expect(footer.hidden).toBe(false);
  expect([...footer.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href"), link.target])).toEqual([
    ["About", "https://pdf.hubnx.com/about/", ""],
    ["Feedback", "https://pdf.hubnx.com/feedback/", ""],
    ["Privacy", "https://pdf.hubnx.com/privacy/", ""],
    ["Terms", "https://pdf.hubnx.com/terms/", ""],
    ["Open-source licenses", "licenses/", ""],
  ]);
  expect(footer.querySelector("label")?.textContent).toContain(words.theme.label);
  expect(footer.querySelector("select")).not.toBeNull();
  shell.showDocument({ fileName: "agreement.pdf" });
  expect(footer.hidden).toBe(true);
  expect(container.querySelector("header select")).toBeNull();
  container.querySelector<HTMLButtonElement>("header button")!.click();
  await vi.waitFor(() => expect(footer.hidden).toBe(false));
});

test("the reader mounts its tools in the only panel, with no tabs", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const createReader = vi.spyOn(reader, "createReader");
  activeShell = bootApp({ container, browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: fakeStorage() } });
  activeShell.showDocument({ fileName: "agreement.pdf" });
  expect(container.querySelectorAll("aside")).toHaveLength(1);
  expect(container.querySelector('[role="tab"], [role="tablist"], [role="tabpanel"]')).toBeNull();
  const { fillAndSign } = createReader.mock.calls[0]![0];
  expect(fillAndSign).toBe(activeShell.getPanelElement());
  fillAndSign.append("Tools for this PDF");
  expect(container.querySelector('aside[aria-label="Tools"] .tools-content')?.textContent).toBe("Tools for this PDF");
});

function openOnPhone() {
  const { happyDOM } = window as unknown as TestWindow;
  const width = window.innerWidth;
  onTestFinished(() => happyDOM.setViewport({ width }));
  happyDOM.setViewport({ width: 320 });
  const { container, shell } = mount();
  shell.showDocument({ fileName: "agreement.pdf" });
  const toggle = container.querySelector<HTMLButtonElement>("aside > button")!;
  const content = container.querySelector<HTMLElement>(".tools-content")!;
  return { container, shell, toggle, content, happyDOM };
}

test("Tools keeps the same panel, input and scroll on reopening", () => {
  const { shell, toggle, content } = openOnPhone();
  expect(toggle).toBeInstanceOf(HTMLButtonElement);
  expect(toggle.type).toBe("button");
  expect(toggle.textContent).toBe(words.document.sidePanelLabel);
  expect(toggle.nextElementSibling).toBe(content);
  expect(content.id).toBeTruthy();
  expect(toggle.getAttribute("aria-controls")).toBe(content.id);
  const checkToggle = (icon: "plus" | "minus") => {
    expect(toggle.getAttribute("aria-expanded")).toBe(String(icon === "minus"));
    expect(toggle.querySelector("svg")?.isEqualNode(makeIcon({ ownerDocument: document, name: icon }))).toBe(true);
  };
  checkToggle("plus");
  toggle.click();
  checkToggle("minus");
  expect(document.activeElement).toBe(toggle);

  const panel = shell.getPanelElement();
  const input = document.createElement("input");
  panel.append(input);
  input.focus();
  input.value = "unfinished";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  content.scrollTop = 42;
  toggle.click();
  checkToggle("plus");
  expect(document.activeElement).toBe(toggle);
  toggle.click();
  checkToggle("minus");
  expect(document.activeElement).toBe(toggle);
  expect(shell.getPanelElement()).toBe(panel);
  expect(panel.parentElement).toBe(content);
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("input")).toBe(input);
  expect(input.value).toBe("unfinished");
  expect(content.scrollTop).toBe(42);
});

test("crossing 640px moves only focus that would disappear and the phone choice lasts one document", () => {
  const { container, shell, toggle, happyDOM } = openOnPhone();
  expect(toggle).toBeInstanceOf(HTMLButtonElement);
  const tools = shell.getPanelElement().parentElement!;
  toggle.focus();
  happyDOM.setViewport({ width: 640 });
  expect(document.activeElement).toBe(tools);
  const input = document.createElement("input");
  shell.getPanelElement().append(input);
  input.focus();
  happyDOM.setViewport({ width: 639 });
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");

  const field = document.createElement("input");
  shell.getViewportElement().append(field);
  field.focus();
  happyDOM.setViewport({ width: 640 });
  expect(document.activeElement).toBe(field);
  happyDOM.setViewport({ width: 639 });
  expect(document.activeElement).toBe(field);

  toggle.click();
  input.focus();
  happyDOM.setViewport({ width: 640 });
  expect(document.activeElement).toBe(input);
  happyDOM.setViewport({ width: 320 });
  expect(document.activeElement).toBe(input);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  shell.showStart();
  const start = container.querySelector<HTMLElement>(".shell-start")!;
  expect(start.hidden).toBe(false);
  happyDOM.setViewport({ width: 640 });
  expect(document.activeElement).toBe(start);
  shell.showDocument({ fileName: "next.pdf" });
  happyDOM.setViewport({ width: 320 });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(start.hidden).toBe(true);
  const aside = container.querySelector("aside")!;
  shell.destroy();
  activeShell = null;
  expect(container.childElementCount).toBe(0);
  // A detached button can't take focus, so put it back to catch a surviving width listener.
  document.body.append(aside);
  toggle.focus();
  toggle.click();
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  happyDOM.setViewport({ width: 640 });
  expect(document.activeElement).toBe(toggle);
});

test("the phone row stays above scrollable tools and only the contents show at 640px", () => {
  const style = document.createElement("style");
  style.textContent = ["app-shell.css", "../reader/reader.css"]
    .map(file => readFileSync(resolve(import.meta.dirname, file), "utf8")).join("\n");
  const { toggle, content, happyDOM } = openOnPhone();
  const aside = toggle.parentElement!;
  aside.style.setProperty("--hubnx-inset-bottom", "23px");
  function layout() {
    // Refresh Happy DOM's cached styles after a sibling attribute or media query changes.
    document.body.append(style);
    return {
      toggle: getComputedStyle(toggle).display,
      content: getComputedStyle(content).display,
      cap: getComputedStyle(aside).maxHeight,
    };
  }
  const collapsed = { toggle: "flex", content: "none", cap: "40dvh" };
  expect(layout()).toEqual(collapsed);
  expect(getComputedStyle(aside).minHeight).toBe("calc(44px + 1px + 23px)");
  toggle.click();
  expect(layout()).toEqual({ toggle: "flex", content: "flex", cap: "40dvh" });
  expect(getComputedStyle(toggle).minHeight).toBe("44px");
  expect(getComputedStyle(aside).minHeight).toBe("calc(128px + 23px)");
  expect(getComputedStyle(aside).overflowWrap).toBe("anywhere");
  expect(getComputedStyle(content).flexDirection).toBe("column");
  expect(getComputedStyle(content).minHeight).toBe("0");
  expect(getComputedStyle(content).overflow).toBe("auto");
  toggle.click();
  expect(layout()).toEqual(collapsed);
  happyDOM.setViewport({ width: 640 });
  expect(layout()).toEqual({ toggle: "none", content: "flex", cap: "none" });
  expect(getComputedStyle(aside).minHeight).toBe("0");
  happyDOM.setViewport({ width: 639 });
  expect(layout()).toEqual(collapsed);
});

test("Rule: non-PDF drops are refused with a plain message while valid PDFs, callbacks, and destroy work", async () => {
  const recent = fixtureRecent("r1", "invoice.pdf");
  const { container, recentFiles, shell, onOpenFile, onOpenRecent, onThemeChange } = mount([recent]);
  const dropZone = container.querySelector<HTMLElement>(".drop-zone")!;
  const dropError = container.querySelector<HTMLElement>('[role="alert"]')!;

  for (const invalidFile of [
    fixtureFile("notes.txt", "text/plain", "hello"),
    fixtureFile("fake.pdf", "text/plain", "hello"),
    fixtureFile("plain-empty-mime.pdf", "", "just plain text"),
    fixtureFile("plain-pdf-mime.pdf", "application/pdf", "just plain text"),
  ]) {
    dropError.hidden = true;
    dropError.textContent = "";
    dispatchDrop(dropZone, invalidFile);
    await vi.waitFor(() => {
      expect(dropError.hidden).toBe(false);
      expect(dropError.textContent).toBe(words.start.notPdfError);
    }, { timeout: 10_000 });
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(recentFiles.list()).toEqual([recent]);
  }

  const unreadable = fixtureFile("moved.pdf");
  vi.spyOn(unreadable, "slice").mockImplementation(() => { throw new DOMException("Gone", "NotFoundError"); });
  dispatchDrop(dropZone, unreadable);
  await vi.waitFor(() => expect(dropError.textContent).toBe(words.reader.openFailed), { timeout: 10_000 });
  expect(dropError.hidden).toBe(false);
  expect(onOpenFile).not.toHaveBeenCalled();

  const scan = fixtureFile("scan", "application/octet-stream");
  dispatchDrop(dropZone, scan);
  await vi.waitFor(() => expect(onOpenFile).toHaveBeenLastCalledWith(scan), { timeout: 10_000 });

  const untypedPdf = fixtureFile("dropped.pdf", "");
  dropZone.dispatchEvent(new Event("dragenter", { bubbles: true, cancelable: true }));
  expect(dropZone.dataset.dragOver).toBe("true");
  dropZone.dispatchEvent(new Event("dragleave", { bubbles: true }));
  expect(dropZone.dataset.dragOver).toBeUndefined();
  dispatchDrop(dropZone, untypedPdf);
  await vi.waitFor(() => {
    expect(onOpenFile).toHaveBeenCalledWith(untypedPdf);
    expect(dropError.hidden).toBe(true);
  }, { timeout: 10_000 });

  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const pickedPdf = fixtureFile("sample.pdf");
  Object.defineProperty(fileInput, "files", { value: [pickedPdf], configurable: true });
  fileInput.dispatchEvent(new Event("change"));
  await vi.waitFor(() => {
    expect(onOpenFile).toHaveBeenLastCalledWith(pickedPdf);
  }, { timeout: 10_000 });

  container.querySelector<HTMLButtonElement>(".recent-open")?.click();
  expect(onOpenRecent).toHaveBeenCalledWith(recent);

  const themeSelect = container.querySelector<HTMLSelectElement>(".theme-select")!;
  themeSelect.value = "dark";
  themeSelect.dispatchEvent(new Event("change"));
  expect(onThemeChange).toHaveBeenCalledWith("dark");

  shell.showDocument({ fileName: "sample.pdf" });
  expect(container.querySelector(".document-filename")?.textContent).toBe("sample.pdf");
  container.querySelector<HTMLButtonElement>(".button-secondary")?.click();
  await vi.waitFor(() => expect(container.querySelector<HTMLElement>(".shell-start")?.hidden).toBe(false));

  shell.destroy();
  activeShell = null;
  expect(container.childElementCount).toBe(0);
  onThemeChange.mockClear();
  // A listener that outlived the shell would start reading the file at once, before any callback.
  const startReading = vi.spyOn(pickedPdf, "slice");
  fileInput.dispatchEvent(new Event("change"));
  themeSelect.dispatchEvent(new Event("change"));
  expect(startReading).not.toHaveBeenCalled();
  expect(onThemeChange).not.toHaveBeenCalled();
});

test("saving and resetting settings immediately updates the mounted theme", () => {
  const storage = fakeStorage();
  const container = document.createElement("div");
  document.body.append(container);
  activeShell = bootApp({
    container,
    browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: storage },
  });
  const initial = document.documentElement.dataset.theme;
  const select = container.querySelector<HTMLSelectElement>(".theme-select")!;
  const theme = initial === "light" ? "dark" : "light";
  saveSettings({ storage, settings: { ...defaultSettings, theme } });
  expect(document.documentElement.dataset.theme).toBe(theme);
  expect(select.value).toBe(theme);
  resetSettings({ storage });
  expect(document.documentElement.dataset.theme).toBe(initial);
  expect(select.value).toBe("system");
});

test("Rule: blocked or corrupt localStorage never stops mounting and shows the same plain notice", () => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

  const blockedContainer = document.createElement("div");
  document.body.append(blockedContainer);
  const blockedWindow = {
    document,
    matchMedia: window.matchMedia.bind(window),
    get localStorage(): Storage { throw new DOMException("Blocked", "SecurityError"); },
  };
  activeShell = bootApp({ container: blockedContainer, browserWindow: blockedWindow });
  expect(blockedContainer.querySelectorAll(".recent-item").length).toBe(0);
  const blockedNotice = blockedContainer.querySelector<HTMLElement>(".recent-notice");
  expect(blockedNotice?.closest("section")?.hidden).toBe(false);
  expect(blockedNotice?.hidden).toBe(false);
  expect(blockedNotice?.textContent).toBe(words.start.recentStorageError);
  const themeSelect = blockedContainer.querySelector<HTMLSelectElement>(".theme-select")!;
  themeSelect.value = "dark";
  expect(() => themeSelect.dispatchEvent(new Event("change"))).not.toThrow();
  expect(document.documentElement.dataset.theme).toBe("dark");
  activeShell.destroy();

  const corruptStorage = fakeStorage({ [recentFilesStorageKey]: "{not-valid-json" });
  const corruptContainer = document.createElement("div");
  document.body.append(corruptContainer);
  activeShell = bootApp({
    container: corruptContainer,
    browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: corruptStorage },
  });
  expect(corruptContainer.querySelectorAll(".recent-item").length).toBe(0);
  const corruptNotice = corruptContainer.querySelector<HTMLElement>(".recent-notice");
  expect(corruptNotice?.hidden).toBe(false);
  expect(corruptNotice?.textContent).toBe(words.start.recentStorageError);
  expect(errorLog.mock.calls.filter(([name]) => name === "RecentFilesStorageError")).toHaveLength(2);
});

test("Rule: a recent entry asks for its file again, since the app keeps no copy, and only a PDF that opened is recorded", async () => {
  const newer = fixtureRecent("new-1", "newer.pdf", "2026-12-20T12:00:00.000Z");
  const older = fixtureRecent(`older.pdf:8:${fixedLastModified}`, "older.pdf", "2026-12-19T08:00:00.000Z");
  const storage = fakeStorage({ [recentFilesStorageKey]: JSON.stringify([newer, older]) });
  const stored = () => (JSON.parse(storage.getItem(recentFilesStorageKey) ?? "[]") as RecentFileEntry[]);
  const container = document.createElement("div");
  document.body.append(container);
  const openFile = vi.spyOn(reader, "createReader").mockReturnValue({
    showProblem: vi.fn(),
    mayClose: vi.fn(async () => true),
    open: vi.fn()
      .mockResolvedValueOnce({ status: "failed", message: "This PDF couldn't be opened." })
      .mockResolvedValueOnce({ status: "open" }),
    close: vi.fn(),
  });

  const reopenedAt = "2026-12-20T18:30:00.000Z";
  activeShell = bootApp({
    container,
    browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: storage },
    now: () => new Date(reopenedAt),
  });
  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const chooserOpened = vi.spyOn(fileInput, "click").mockImplementation(() => {});
  container.querySelectorAll<HTMLButtonElement>(".recent-open")[1]!.click();
  expect(chooserOpened).toHaveBeenCalledTimes(1);
  expect(container.querySelector<HTMLElement>(".drop-error")?.textContent).toBe(words.start.chooseAgain("older.pdf"));
  expect(container.querySelector<HTMLElement>(".shell-start")?.hidden).toBe(false);

  const dropZone = container.querySelector<HTMLElement>(".drop-zone")!;
  dispatchDrop(dropZone, fixtureFile("older.pdf"));
  await vi.waitFor(() => {
    expect(container.querySelector<HTMLElement>(".drop-error")?.textContent).toBe("This PDF couldn't be opened.");
  }, { timeout: 10_000 });
  expect(stored().map((item) => item.name)).toEqual(["newer.pdf", "older.pdf"]);

  dispatchDrop(dropZone, fixtureFile("older.pdf"));
  await vi.waitFor(() => {
    expect(stored().map((item) => item.name)).toEqual(["older.pdf", "newer.pdf"]);
    expect(stored()[0]?.openedAtIso).toBe(reopenedAt);
  }, { timeout: 10_000 });
  expect(container.querySelector(".document-filename")?.textContent).toBe("older.pdf");

  container.querySelector<HTMLButtonElement>(".button-secondary")?.click();
  await vi.waitFor(() => expect(openFile.mock.results[0]?.value.close).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(container.querySelector<HTMLElement>(".shell-start")?.hidden).toBe(false);
});

test("Rule: a PDF the person keeps working on stays, whether they went back to the start or chose another file", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const fakeReader = { mayClose: vi.fn(async () => true), open: vi.fn(async () => ({ status: "open" as const })), showProblem: vi.fn(), close: vi.fn() };
  vi.spyOn(reader, "createReader").mockReturnValue(fakeReader);
  activeShell = bootApp({ container, browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: fakeStorage() } });
  const dropZone = container.querySelector<HTMLElement>(".drop-zone")!;
  dispatchDrop(dropZone, fixtureFile("lease.pdf"));
  await vi.waitFor(() => expect(fakeReader.open).toHaveBeenCalledTimes(1), { timeout: 10_000 });

  fakeReader.mayClose.mockResolvedValue(false);
  container.querySelector<HTMLButtonElement>(".button-secondary")!.click();
  dispatchDrop(dropZone, fixtureFile("other.pdf"));
  await vi.waitFor(() => expect(fakeReader.mayClose).toHaveBeenCalledTimes(3), { timeout: 10_000 });
  await Promise.resolve();
  expect(container.querySelector<HTMLElement>(".shell-start")!.hidden).toBe(true);
  expect(container.querySelector(".document-filename")!.textContent).toBe("lease.pdf");
  expect(fakeReader.open).toHaveBeenCalledTimes(1);
  expect(fakeReader.close).not.toHaveBeenCalled();
});
