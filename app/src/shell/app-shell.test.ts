// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import viteConfig from "../../vite.config.ts";
import { bootApp } from "../main.ts";
import { words } from "../words.ts";
import { mountAppShell, type AppShell, type SidePanelTab } from "./app-shell.ts";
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
  });
  const onOpenFile = vi.fn();
  const onOpenRecent = vi.fn();
  const onThemeChange = vi.fn();
  const shell = mountAppShell({
    container,
    recentFiles,
    onOpenFile,
    onOpenRecent,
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

test("Rule: start screen renders words.ts copy, skip link without HTML duplication, non-focusable file input, and Vite strictPort", async () => {
  expect(Object.isFrozen(words)).toBe(true);
  expect(Object.isFrozen(words.start)).toBe(true);

  const { container, recentFiles } = mount();
  const visibleText = container.textContent ?? "";
  for (const phrase of [
    words.skipToContent,
    words.appTitle,
    words.start.dropPrompt,
    words.start.openButton,
    words.start.recentHeading,
    words.start.recentEmpty,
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

  await recentFiles.record(fixtureRecent("doc-1", "contract.pdf"));
  activeShell?.showStart();
  expect(container.querySelector(".recent-open")?.textContent).toBe("contract.pdf");
  container.querySelector<HTMLButtonElement>(".recent-remove")?.click();
  await vi.waitFor(() => {
    expect(recentFiles.list()).toEqual([]);
    expect(container.querySelector<HTMLElement>(".recent-empty")?.hidden).toBe(false);
  }, { timeout: 10_000 });
});

test("Rule: document screen shows one side panel with three keyboard-navigable tabs", () => {
  const { container, shell } = mount();
  shell.showDocument({ fileName: "agreement.pdf" });

  expect(container.querySelectorAll("aside").length).toBe(1);
  const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    words.tabs.fillAndSign,
    words.tabs.signatures,
    words.tabs.askOthers,
  ]);

  const tabIds: SidePanelTab[] = ["fill-and-sign", "signatures", "ask-others"];
  for (const [index, tabId] of tabIds.entries()) {
    const tab = tabs[index]!;
    const panel = shell.getTabPanelElement(tabId);
    expect(tab.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
    expect(panel.hidden).toBe(tabId !== "fill-and-sign");
  }

  const tablist = container.querySelector<HTMLElement>('[role="tablist"]')!;
  const press = (key: string) => tablist.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  press("ArrowRight");
  expect(shell.getActiveTab()).toBe("signatures");
  expect(document.activeElement).toBe(tabs[1]);

  press("End");
  expect(shell.getActiveTab()).toBe("ask-others");
  expect(shell.getTabPanelElement("ask-others").textContent).toContain(words.tabs.askOthersNotice);

  press("ArrowRight");
  expect(shell.getActiveTab()).toBe("fill-and-sign");
  press("ArrowLeft");
  expect(shell.getActiveTab()).toBe("ask-others");
  press("Home");
  expect(shell.getActiveTab()).toBe("fill-and-sign");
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
  expect(container.querySelector<HTMLElement>(".shell-start")?.hidden).toBe(false);

  shell.destroy();
  activeShell = null;
  expect(container.childElementCount).toBe(0);
  onOpenFile.mockClear();
  onThemeChange.mockClear();
  fileInput.dispatchEvent(new Event("change"));
  themeSelect.dispatchEvent(new Event("change"));
  expect(onOpenFile).not.toHaveBeenCalled();
  expect(onThemeChange).not.toHaveBeenCalled();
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
  expect(corruptStorage.getItem(recentFilesStorageKey)).toBe("[]");
  expect(errorLog).toHaveBeenCalledTimes(2);
});

test("Rule: opening a recent entry updates its opening time and moves it to the top", async () => {
  const newer = fixtureRecent("new-1", "newer.pdf", "2026-12-20T12:00:00.000Z");
  const older = fixtureRecent("old-1", "older.pdf", "2026-12-19T08:00:00.000Z");
  const storage = fakeStorage({ [recentFilesStorageKey]: JSON.stringify([newer, older]) });
  const container = document.createElement("div");
  document.body.append(container);

  const reopenedAt = "2026-12-20T18:30:00.000Z";
  activeShell = bootApp({
    container,
    browserWindow: { document, matchMedia: window.matchMedia.bind(window), localStorage: storage },
    now: () => new Date(reopenedAt),
  });

  const recentButtons = Array.from(container.querySelectorAll<HTMLButtonElement>(".recent-open"));
  expect(recentButtons.map((button) => button.textContent)).toEqual(["newer.pdf", "older.pdf"]);

  recentButtons[1]!.click();
  expect(container.querySelector(".document-filename")?.textContent).toBe("older.pdf");

  await vi.waitFor(() => {
    const stored = JSON.parse(storage.getItem(recentFilesStorageKey) ?? "[]") as RecentFileEntry[];
    expect(stored.map((item) => item.id)).toEqual(["old-1", "new-1"]);
    expect(stored[0]?.openedAtIso).toBe(reopenedAt);
  }, { timeout: 10_000 });

  container.querySelector<HTMLButtonElement>(".button-secondary")?.click();
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>(".recent-open")).map((button) => button.textContent),
  ).toEqual(["older.pdf", "newer.pdf"]);
});
