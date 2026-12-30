import { hasPdfHeader, PDF_HEADER_SCAN_BYTES } from "../document/pdf-header.ts";
import { DEFAULT_MAX_PDF_BYTES } from "../document/pdf-loader.ts";
import { phoneOf, type PhoneShell } from "../phone.ts";
import { productSite } from "../product.ts";
import type { ThemePreference } from "../theme/tokens.ts";
import { words } from "../words.ts";
import { elementMaker } from "./element.ts";
import { makeIcon } from "./icons.ts";
import type { RecentFileEntry, RecentFilesStore } from "./recent-files.ts";

export type ShellScreen = "start" | "document";

export interface AppShellOptions {
  container: HTMLElement;
  phone?: PhoneShell | undefined;
  onDocumentProblem: (message: string) => void;
  recentFiles: RecentFilesStore;
  mayClose: () => Promise<boolean>;
  onOpenFile: (file: File, contents?: ArrayBuffer) => void;
  onOpenRecent?: (entry: RecentFileEntry) => void;
  onBackToStart: () => void;
  onThemeChange?: (preference: ThemePreference) => void;
  initialThemePreference?: ThemePreference;
}
export interface AppShell {
  /** The message, if any, shows where the person chooses a file. */
  showStart(options?: { message?: string }): void;
  chooseFile(): void;
  showDocument(options: { fileName: string }): void;
  refreshRecentFiles(): void;
  setRecentNotice(message: string | null): void;
  setThemePreference(preference: ThemePreference): void;
  getViewportElement(): HTMLElement;
  getPanelElement(): HTMLElement;
  destroy(): void;
}

const themeOptions: readonly [ThemePreference, string][] = [["system", words.theme.system], ["light", words.theme.light], ["dark", words.theme.dark]];

/** Reads only the first bytes, since a file's name and type can be wrong. */
async function isPdfFile(file: File): Promise<boolean> {
  return hasPdfHeader(new Uint8Array(await file.slice(0, PDF_HEADER_SCAN_BYTES).arrayBuffer()));
}

export function mountAppShell(options: AppShellOptions): AppShell {
  const { container, recentFiles, onOpenFile, onOpenRecent, onBackToStart, onThemeChange } = options;
  const ownerDocument = container.ownerDocument;
  const kind = phoneOf(ownerDocument);
  const phone = kind && options.phone;
  const dialogOpen = () => ownerDocument.querySelector("dialog[open]") !== null;
  const listeners = new AbortController();
  const { signal } = listeners;

  const element = elementMaker(ownerDocument);
  const button = (className: string, label: string, attributes?: Record<string, string | boolean>) =>
    element("button", { type: "button", class: className, ...attributes }, label);

  const backButton = button("button-secondary", words.document.backToStart);
  backButton.prepend(makeIcon({ ownerDocument, name: "back" }));
  const homeLink = kind ? element("span") : element("a", { href: productSite, rel: "noopener noreferrer" });
  homeLink.className = "product-link";
  homeLink.append(element("img", { src: `${import.meta.env.BASE_URL}favicon.svg`, alt: "", width: "28", height: "28" }), words.appTitle);
  const fileNameHeading = element("h1", { class: "document-filename" });
  const themeSelect = element("select", { class: "theme-select" }, ...themeOptions.map(([value, label]) => element("option", { value }, label)));
  themeSelect.value = options.initialThemePreference ?? "system";

  const site = kind ? "/" : productSite;
  const footer = element("footer", { class: "shell-footer" },
    element("a", { href: `${site}about/` }, words.footer.about),
    kind ? element("a", { href: "mailto:pdf@hubnx.com" }, "pdf@hubnx.com")
      : element("a", { href: `${site}feedback/` }, words.footer.feedback),
    element("a", { href: `${site}privacy/` }, words.footer.privacy),
    element("a", { href: `${site}terms/` }, words.footer.terms),
    element("a", { href: import.meta.env.MODE === "phone" ? "/licenses/" : "licenses/" }, words.footer.licenses),
    element("label", { class: "theme-control" }, words.theme.label, themeSelect),
  );

  // Hidden input takes no keyboard focus; the visible Open button triggers it.
  const fileInput = element("input", { type: "file", accept: "application/pdf,.pdf", tabindex: "-1", "aria-hidden": "true", hidden: true });
  const openButton = button("button-primary", words.start.openButton);
  const dropError = element("p", { class: "drop-error", role: "alert", hidden: true });
  const dropZone = element("div", { class: "drop-zone" }, element("p", { class: "drop-prompt" }, words.start.dropPrompt), fileInput, openButton, dropError);

  const recentNotice = element("p", { class: "recent-notice", role: "status", hidden: true });
  const recentList = element("ul", { class: "recent-list" });
  const recentSection = element("section", { class: "recent-section", "aria-labelledby": "recent-files-heading" },
    element("h2", { class: "recent-heading", id: "recent-files-heading" }, words.start.recentHeading), recentNotice, recentList);
  const startMain = element(
    "main",
    { class: "shell-start", tabindex: "-1" },
    element("h1", { class: "start-title" }, words.start.title),
    dropZone,
    element("p", { class: "start-privacy" }, words.start.privacy),
    recentSection,
  );

  const viewport = element("main", { class: "document-viewport", tabindex: "-1", "aria-label": words.document.viewportLabel });
  const panel = element("div");
  const tools = element("div", { id: "tools-content", class: "tools-content", tabindex: "-1" }, panel);
  const toolsToggle = button("tools-toggle", words.document.sidePanelLabel, { "aria-controls": tools.id });
  const sidePanel = element("aside", { class: "side-panel", "aria-label": words.document.sidePanelLabel }, toolsToggle, tools);
  const documentScreen = element("div", { class: "shell-document" }, viewport, sidePanel);
  container.replaceChildren(
    element(
      "div",
      { class: "shell" },
      element("a", { class: "skip-link", href: "#main-content" }, words.skipToContent),
      element("header", { class: "shell-header" }, backButton, homeLink, fileNameHeading),
      startMain,
      footer,
      documentScreen,
    ),
  );

  let dragDepth = 0;
  // A new choice or Back supersedes a slow read. Finishing an earlier dialog doesn't.
  let fileCheckSequence = 0;

  // The button remembers the phone choice. On wider screens CSS always shows the tools.
  function setToolsExpanded({ expanded }: { expanded: boolean }): void {
    toolsToggle.setAttribute("aria-expanded", String(expanded));
    toolsToggle.firstElementChild?.remove();
    toolsToggle.prepend(makeIcon({ ownerDocument, name: expanded ? "minus" : "plus" }));
  }

  const toolsCollapsed = () => toolsToggle.getAttribute("aria-expanded") === "false";
  toolsToggle.addEventListener("click", () => {
    toolsToggle.focus();
    setToolsExpanded({ expanded: toolsCollapsed() });
  }, { signal });

  const wideScreen = ownerDocument.defaultView!.matchMedia("(min-width: 640px)");
  panel.addEventListener("revealtools", () => { if (!wideScreen.matches) setToolsExpanded({ expanded: true }); }, { signal });
  function moveToolsFocus(): void {
    if (documentScreen.hidden) return;
    const focused = ownerDocument.activeElement;
    if (wideScreen.matches && focused === toolsToggle) tools.focus();
    if (!wideScreen.matches && toolsCollapsed() && tools.contains(focused)) toolsToggle.focus();
  }
  wideScreen.addEventListener("change", moveToolsFocus);
  signal.addEventListener("abort", () => wideScreen.removeEventListener("change", moveToolsFocus));

  function renderRecentFiles(): void {
    if (signal.aborted || startMain.hidden) return;
    const entries = recentFiles.list();
    const focused = ownerDocument.activeElement;
    const hadFocus = recentList.contains(focused);
    recentSection.hidden = entries.length === 0 && recentNotice.hidden;
    recentList.hidden = entries.length === 0;
    recentList.replaceChildren(...entries.map((entry) =>
      element("li", { class: "recent-item" }, button("recent-open", entry.name, { "data-open-recent-id": entry.id }), button("recent-remove", words.start.removeRecent, { "data-remove-recent-id": entry.id, "aria-label": `${words.start.removeRecent} ${entry.name}` })),
    ));
    if (hadFocus) {
      const buttons = [...recentList.querySelectorAll("button")];
      (buttons.find((item) => item.isEqualNode(focused)) ?? openButton).focus();
    }
  }

  function setRecentNotice(message: string | null): void {
    recentNotice.textContent = message ?? "";
    recentNotice.hidden = !message;
    renderRecentFiles();
  }

  function setScreen(screen: ShellScreen, fileName?: string): void {
    const onStart = screen === "start";
    // A filled PDF lives in this tab until the person downloads a copy.
    if ("target" in homeLink) homeLink.target = onStart ? "" : "_blank";
    startMain.hidden = footer.hidden = !onStart;
    documentScreen.hidden = backButton.hidden = fileNameHeading.hidden = onStart;
    if (fileName !== undefined) fileNameHeading.textContent = fileName;
    if (onStart) { startMain.id = "main-content"; viewport.removeAttribute("id"); dropError.hidden = true; renderRecentFiles(); }
    else {
      startMain.removeAttribute("id");
      viewport.id = "main-content";
      setToolsExpanded({ expanded: false });
      backButton.focus();
    }
  }

  function showStart({ message }: { message?: string } = {}): void {
    setScreen("start");
    dropError.textContent = message ?? "";
    dropError.hidden = !message;
    startMain.focus();
  }

  function showFileProblem(message: string): void {
    if (startMain.hidden) return options.onDocumentProblem(message);
    dropError.textContent = message;
    dropError.hidden = false;
  }

  let waiting: (() => void) | undefined;
  let replacing: Promise<boolean> | undefined;

  // The phone hands over a file only once. Leaving before delivery would discard it.
  const pageLinks = import.meta.env.MODE === "phone" && phone ? footer.querySelectorAll('a[href^="/"]') : null;
  function setPageLinks(state: "enabled" | "disabled"): void {
    if (!pageLinks) return;
    for (const link of pageLinks) {
      if (state === "disabled") link.setAttribute("aria-disabled", "true");
      else link.removeAttribute("aria-disabled");
    }
  }

  function cancelFileCheck(): void {
    fileCheckSequence++;
    setPageLinks("enabled");
  }

  async function handleFile(source: File | Promise<File> | undefined): Promise<void> {
    if (!source) return;
    waiting = undefined;
    setPageLinks("disabled");
    const sequence = ++fileCheckSequence;
    const current = () => !signal.aborted && sequence === fileCheckSequence;
    const file = await Promise.resolve(source).catch(() => null);
    if (!current()) return;
    const valid = file && await isPdfFile(file).catch(() => null);
    if (!current()) return;
    // A readable header doesn't guarantee the rest. Read once before giving up the open PDF.
    const contents = file && valid && startMain.hidden && file.size <= DEFAULT_MAX_PDF_BYTES
      ? await file.arrayBuffer().catch(() => null) : undefined;
    function ready(): boolean {
      if (!current()) return false;
      // Our dialogs stay mounted until the close event delivers the person's answer.
      if (phone && (dialogOpen() || ownerDocument.querySelector("dialog.dialog"))) { waiting = deliver; return false; }
      return true;
    }
    async function deliver(): Promise<void> {
      try {
        if (!file || !valid || contents === null) {
          if (ready()) showFileProblem(valid === false ? words.start.notPdfError : words.reader.openFailed);
          return;
        }
        // The question is about losing the current PDF, whichever file replaces it.
        if (!replacing) {
          if (!ready()) return;
          replacing = options.mayClose().finally(() => { replacing = undefined; });
        }
        if (!await replacing || !ready()) return;
        dropError.hidden = true;
        onOpenFile(file, contents);
      } finally {
        if (pageLinks && current() && !waiting) setPageLinks("enabled");
      }
    }
    await deliver();
  }

  backButton.addEventListener("click", async () => {
    cancelFileCheck();
    if (await options.mayClose() && !signal.aborted && !dialogOpen()) onBackToStart();
  }, { signal });
  themeSelect.addEventListener("change", () => onThemeChange?.(themeSelect.value as ThemePreference), { signal });
  const chooseFile = () => fileInput.click();
  openButton.addEventListener("click", chooseFile, { signal });
  fileInput.addEventListener("change", () => { void handleFile(fileInput.files?.[0]); fileInput.value = ""; }, { signal });

  recentList.addEventListener("click", (event) => {
    const target = (event.target as Element | null)?.closest("button");
    if (!target) return;
    if (target.dataset.removeRecentId) {
      void recentFiles.remove(target.dataset.removeRecentId).then(renderRecentFiles);
    } else if (target.dataset.openRecentId) {
      const entry = recentFiles.list().find((item) => item.id === target.dataset.openRecentId);
      if (entry) { cancelFileCheck(); onOpenRecent?.(entry); }
    }
  }, { signal });

  for (const type of ["dragenter", "dragover"] as const) {
    dropZone.addEventListener(type, (event) => { event.preventDefault(); if (type === "dragenter") dragDepth += 1; dropZone.dataset.dragOver = "true"; }, { signal });
  }
  dropZone.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) delete dropZone.dataset.dragOver; }, { signal });
  dropZone.addEventListener("drop", (event) => { event.preventDefault(); dragDepth = 0; delete dropZone.dataset.dragOver; void handleFile(event.dataTransfer?.files?.[0]); }, { signal });

  setScreen("start");

  if (kind === "android") {
    ownerDocument.addEventListener("phone-back", event => {
      if (backButton.hidden || dialogOpen()) return;
      event.preventDefault();
      backButton.click();
    }, { signal });
  }
  if (phone) {
    ownerDocument.addEventListener("close", () => {
      // Let the dialog's answer finish changing screens before offering another file.
      if (waiting) setTimeout(waiting, 0);
      waiting = undefined;
    }, { capture: true, signal });
    void phone.onOpened(handleFile).catch(() => {
      console.error("pdf.phone_open_listener_failed");
      if (!signal.aborted) showFileProblem(words.reader.openFailed);
    });
  }

  return {
    showStart,
    chooseFile,
    showDocument: ({ fileName }) => setScreen("document", fileName),
    refreshRecentFiles: renderRecentFiles,
    setRecentNotice,
    setThemePreference(preference) { themeSelect.value = preference; },
    getViewportElement: () => viewport,
    getPanelElement: () => panel,
    destroy() { listeners.abort(); waiting = undefined; container.replaceChildren(); },
  };
}
