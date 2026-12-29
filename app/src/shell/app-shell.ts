// Plan (Pages › The app's screens): "Start (open, drop, recent) · the document with one side panel of three tabs: Fill & sign, Signatures (the report), Ask others (R2)".
import { hasPdfHeader, PDF_HEADER_SCAN_BYTES } from "../document/pdf-header.ts";
import type { ThemePreference } from "../theme/tokens.ts";
import { words } from "../words.ts";
import { elementMaker } from "./element.ts";
import type { RecentFileEntry, RecentFilesStore } from "./recent-files.ts";

export type SidePanelTab = "fill-and-sign" | "signatures" | "ask-others";
export type ShellScreen = "start" | "document";

export interface AppShellOptions {
  container: HTMLElement;
  recentFiles: RecentFilesStore;
  onOpenFile: (file: File) => void;
  onOpenRecent?: (entry: RecentFileEntry) => void;
  /** The person wants to go back to the start; the app decides whether the PDF may close. */
  onBackToStart: () => void;
  onThemeChange?: (preference: ThemePreference) => void;
  initialThemePreference?: ThemePreference;
}
export interface AppShell {
  /** The message, if any, shows where the person chooses a file. */
  showStart(options?: { message?: string }): void;
  chooseFile(): void;
  showDocument(options: { fileName: string }): void;
  setRecentNotice(message: string | null): void;
  setThemePreference(preference: ThemePreference): void;
  selectTab(tab: SidePanelTab): void;
  getActiveTab(): SidePanelTab;
  getViewportElement(): HTMLElement;
  getTabPanelElement(tab: SidePanelTab): HTMLElement;
  destroy(): void;
}

const tabs: readonly [SidePanelTab, string][] = [["fill-and-sign", words.tabs.fillAndSign], ["signatures", words.tabs.signatures], ["ask-others", words.tabs.askOthers]];
const themeOptions: readonly [ThemePreference, string][] = [["system", words.theme.system], ["light", words.theme.light], ["dark", words.theme.dark]];

/** Reads only the first bytes, since a file's name and type can be wrong. */
async function isPdfFile(file: File): Promise<boolean> {
  return hasPdfHeader(new Uint8Array(await file.slice(0, PDF_HEADER_SCAN_BYTES).arrayBuffer()));
}

export function mountAppShell(options: AppShellOptions): AppShell {
  const { container, recentFiles, onOpenFile, onOpenRecent, onBackToStart, onThemeChange } = options;
  const ownerDocument = container.ownerDocument;
  const listeners = new AbortController();
  const { signal } = listeners;

  const element = elementMaker(ownerDocument);
  const button = (className: string, label: string, attributes?: Record<string, string | boolean>) =>
    element("button", { type: "button", class: className, ...attributes }, label);

  const backButton = button("button-secondary", words.document.backToStart);
  const fileNameHeading = element("h1", { class: "document-filename" });
  const themeSelect = element("select", { class: "theme-select" }, ...themeOptions.map(([value, label]) => element("option", { value }, label)));
  themeSelect.value = options.initialThemePreference ?? "system";

  // Hidden input takes no keyboard focus; the visible Open button triggers it.
  const fileInput = element("input", { type: "file", accept: "application/pdf,.pdf", tabindex: "-1", "aria-hidden": "true", hidden: true });
  const openButton = button("button-primary", words.start.openButton);
  const dropError = element("p", { class: "drop-error", role: "alert", hidden: true });
  const dropZone = element("div", { class: "drop-zone" }, element("p", { class: "drop-prompt" }, words.start.dropPrompt), fileInput, openButton, dropError);

  const recentNotice = element("p", { class: "recent-notice", role: "status", hidden: true });
  const recentEmpty = element("p", { class: "recent-empty" }, words.start.recentEmpty);
  const recentList = element("ul", { class: "recent-list" });
  const startMain = element(
    "main",
    { class: "shell-start", tabindex: "-1" },
    element("h1", { class: "start-title" }, words.appTitle),
    dropZone,
    element("section", { class: "recent-section", "aria-labelledby": "recent-files-heading" }, element("h2", { class: "recent-heading", id: "recent-files-heading" }, words.start.recentHeading), recentNotice, recentEmpty, recentList),
  );

  const viewport = element("main", { class: "document-viewport", tabindex: "-1", "aria-label": words.document.viewportLabel });
  const tabButtons = {} as Record<SidePanelTab, HTMLButtonElement>;
  const tabPanels = {} as Record<SidePanelTab, HTMLElement>;
  const tablist = element("div", { class: "tablist", role: "tablist", "aria-label": words.document.sidePanelLabel });
  for (const [tab, label] of tabs) {
    const tabButton = button("tab", label, { id: `tab-${tab}`, role: "tab", "aria-controls": `panel-${tab}` });
    tabButton.addEventListener("click", () => selectTab(tab), { signal });
    tabButtons[tab] = tabButton;
    tablist.append(tabButton);
    tabPanels[tab] = element("section", { class: "tabpanel", id: `panel-${tab}`, role: "tabpanel", "aria-labelledby": tabButton.id, tabindex: "0" }, ...(tab === "ask-others" ? [element("p", { class: "panel-notice" }, words.tabs.askOthersNotice)] : []));
  }
  const documentScreen = element("div", { class: "shell-document" }, viewport, element("aside", { class: "side-panel", "aria-label": words.document.sidePanelLabel }, tablist, ...tabs.map(([tab]) => tabPanels[tab])));
  container.replaceChildren(
    element(
      "div",
      { class: "shell" },
      element("a", { class: "skip-link", href: "#main-content" }, words.skipToContent),
      element("header", { class: "shell-header" }, backButton, fileNameHeading, element("label", { class: "theme-control" }, element("span", {}, words.theme.label), themeSelect)),
      startMain,
      documentScreen,
    ),
  );

  let activeTab: SidePanelTab = "fill-and-sign";
  let dragDepth = 0;
  let fileCheckSequence = 0;

  function selectTab(tab: SidePanelTab): void {
    activeTab = tab;
    for (const [candidate] of tabs) {
      const selected = candidate === tab;
      tabButtons[candidate].setAttribute("aria-selected", String(selected));
      tabButtons[candidate].tabIndex = selected ? 0 : -1;
      tabPanels[candidate].hidden = !selected;
    }
  }

  function renderRecentFiles(): void {
    const entries = recentFiles.list();
    recentEmpty.hidden = entries.length > 0 || !recentNotice.hidden;
    recentList.hidden = entries.length === 0;
    recentList.replaceChildren(...entries.map((entry) =>
      element("li", { class: "recent-item" }, button("recent-open", entry.name, { "data-open-recent-id": entry.id }), button("recent-remove", words.start.removeRecent, { "data-remove-recent-id": entry.id, "aria-label": `${words.start.removeRecent} ${entry.name}` })),
    ));
  }

  function setRecentNotice(message: string | null): void {
    recentNotice.textContent = message ?? "";
    recentNotice.hidden = !message;
    renderRecentFiles();
  }

  function setScreen(screen: ShellScreen, fileName?: string): void {
    fileCheckSequence += 1;
    const onStart = screen === "start";
    startMain.hidden = !onStart;
    documentScreen.hidden = backButton.hidden = fileNameHeading.hidden = onStart;
    if (fileName !== undefined) fileNameHeading.textContent = fileName;
    if (onStart) { startMain.id = "main-content"; viewport.removeAttribute("id"); dropError.hidden = true; renderRecentFiles(); }
    else { startMain.removeAttribute("id"); viewport.id = "main-content"; }
  }

  function showStart({ message }: { message?: string } = {}): void {
    setScreen("start");
    dropError.textContent = message ?? "";
    dropError.hidden = !message;
    startMain.focus();
  }

  async function handleFile(file: File | undefined): Promise<void> {
    if (!file) return;
    const sequence = ++fileCheckSequence;
    // A file that can't be read goes on to be opened, which says so.
    const valid = await isPdfFile(file).catch(() => true);
    if (signal.aborted || sequence !== fileCheckSequence) return;
    if (!valid) { dropError.textContent = words.start.notPdfError; dropError.hidden = false; return; }
    dropError.hidden = true;
    onOpenFile(file);
  }

  backButton.addEventListener("click", () => onBackToStart(), { signal });
  themeSelect.addEventListener("change", () => onThemeChange?.(themeSelect.value as ThemePreference), { signal });
  const chooseFile = () => fileInput.click();
  openButton.addEventListener("click", chooseFile, { signal });
  fileInput.addEventListener("change", () => { void handleFile(fileInput.files?.[0]); fileInput.value = ""; }, { signal });

  recentList.addEventListener("click", (event) => {
    const target = (event.target as Element | null)?.closest("button");
    if (!target) return;
    if (target.dataset.removeRecentId) {
      void recentFiles.remove(target.dataset.removeRecentId).then(() => {
        if (!signal.aborted) renderRecentFiles();
      });
    } else if (target.dataset.openRecentId) {
      const entry = recentFiles.list().find((item) => item.id === target.dataset.openRecentId);
      if (entry) onOpenRecent?.(entry);
    }
  }, { signal });

  for (const type of ["dragenter", "dragover"] as const) {
    dropZone.addEventListener(type, (event) => { event.preventDefault(); if (type === "dragenter") dragDepth += 1; dropZone.dataset.dragOver = "true"; }, { signal });
  }
  dropZone.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) delete dropZone.dataset.dragOver; }, { signal });
  dropZone.addEventListener("drop", (event) => { event.preventDefault(); dragDepth = 0; delete dropZone.dataset.dragOver; void handleFile(event.dataTransfer?.files?.[0]); }, { signal });

  tablist.addEventListener("keydown", (event) => {
    const index = tabs.findIndex(([tab]) => tab === activeTab);
    const count = tabs.length;
    const nextIndex = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1 }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex]![0];
    selectTab(nextTab);
    tabButtons[nextTab].focus();
  }, { signal });

  selectTab(activeTab);
  setScreen("start");

  return {
    showStart,
    chooseFile,
    showDocument: ({ fileName }) => setScreen("document", fileName),
    setRecentNotice,
    setThemePreference(preference) { themeSelect.value = preference; },
    selectTab,
    getActiveTab: () => activeTab,
    getViewportElement: () => viewport,
    getTabPanelElement: (tab) => tabPanels[tab],
    destroy() { listeners.abort(); container.replaceChildren(); },
  };
}
