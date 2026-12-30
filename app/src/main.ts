/// <reference types="vite/client" />
import "./theme/tokens.css";
import "./shell/app-shell.css";
import { createThemeController } from "./theme/theme-controller.ts";
import { fetchAhead } from "./document/pdf-loader.ts";
import { latinHandwriting } from "./fonts/handwriting.ts";
import { startDownload } from "./local-download/download.ts";
import { browserShare, type SaveFile, type ShareFile } from "./local-download/hand-over.ts";
import { createReader } from "./reader/reader.ts";
import { phoneOf, type PhoneShell } from "./phone.ts";
import { mountAppShell, type AppShell } from "./shell/app-shell.ts";
import { createRecentFilesStore, type RecentFilesLock, type RecentFilesStorage } from "./shell/recent-files.ts";
import { createSignatures } from "./signature/saved.ts";
import { words } from "./words.ts";

class AppMountError extends Error {
  constructor(message: string) { super(message); this.name = "AppMountError"; }
}

type AppWindow = Pick<Window, "document" | "matchMedia" | "localStorage"> & {
  navigator?: { locks?: RecentFilesLock | null } & Partial<Pick<Navigator, "canShare" | "share">>;
};

function readBrowserLocks(target: AppWindow): RecentFilesLock | undefined {
  try { return target.navigator?.locks ?? undefined; } catch { return undefined; }
}

function readBrowserStorage(target: AppWindow): RecentFilesStorage {
  try { return target.localStorage; } catch (cause) {
    const fail = () => { throw cause; };
    return { getItem: fail, setItem: fail };
  }
}

export function bootApp(options?: {
  container?: HTMLElement;
  browserWindow?: AppWindow;
  now?: () => Date;
  share?: ShareFile | null;
  save?: SaveFile;
  phone?: PhoneShell;
}): AppShell {
  const browserWindow = options?.browserWindow ?? window;
  const ownerDocument = options?.container?.ownerDocument ?? browserWindow.document;
  const now = options?.now ?? (() => new Date());
  ownerDocument.title = words.appTitle;
  // Apple leaves the window enlarged after typing in a small field. Elsewhere this would disable browser zoom.
  const viewport = ownerDocument.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport && CSS.supports("-webkit-touch-callout", "none")) viewport.content += ", maximum-scale=1";

  const container = options?.container ?? ownerDocument.getElementById("app");
  if (!container) throw new AppMountError("Expected #app mount container in index.html.");

  const rawStorage = readBrowserStorage(browserWindow);
  const colorSchemeQuery = browserWindow.matchMedia("(prefers-color-scheme: dark)");
  const themeController = createThemeController({
    storage: rawStorage,
    systemPrefersDark: () => colorSchemeQuery.matches,
    applyTheme: (theme) => { ownerDocument.documentElement.dataset.theme = theme; },
    onPreferenceChange: preference => mounted.setThemePreference(preference),
  });
  const onColorSchemeChange = () => themeController.syncWithSystem();
  colorSchemeQuery.addEventListener("change", onColorSchemeChange);

  let shell: AppShell | null = null;
  let storageNotice: string | null = null;
  const locks = readBrowserLocks(browserWindow);
  const recentFiles = createRecentFilesStore({
    storage: rawStorage,
    locks,
    onStorageError: (error) => {
      console.error(error.name, error.message);
      storageNotice = words.start.recentStorageError;
      shell?.setRecentNotice(storageNotice);
    },
  });

  let saveNotice: string | null = null;
  const recentNotice = () => [saveNotice, storageNotice].filter(Boolean).join(" ") || null;
  const openFile = async (file: File, contents?: ArrayBuffer) => {
    mounted.showDocument({ fileName: file.name });
    mounted.setRecentNotice(recentNotice());
    const result = await reader.open(file, contents, saveNotice);
    if (result.status === "failed") mounted.showStart({ message: result.message });
    if (result.status === "cancelled") mounted.showStart();
    if (result.status !== "open") return;
    await recentFiles.record({ id: `${file.name}:${file.size}:${file.lastModified}`, name: file.name, openedAtIso: now().toISOString(), sizeBytes: file.size });
    mounted.refreshRecentFiles();
  };
  const mounted = mountAppShell({
    container,
    phone: options?.phone,
    onDocumentProblem: (message) => reader.showProblem(message),
    recentFiles,
    initialThemePreference: themeController.getPreference(),
    onThemeChange: (preference) => themeController.setPreference(preference),
    mayClose: () => {
      saveNotice = null;
      return reader.mayClose();
    },
    onBackToStart() {
      reader.close();
      mounted.showStart();
      mounted.setRecentNotice(recentNotice());
    },
    onOpenFile: openFile,
    // A browser gives no way back to a file by its name, so the person picks it again.
    onOpenRecent: (entry) => { mounted.showStart({ message: words.start.chooseAgain(entry.name) }); mounted.chooseFile(); },
  });
  const reader = createReader({
    container: mounted.getViewportElement(),
    fillAndSign: mounted.getPanelElement(),
    signatures: createSignatures({ storage: rawStorage, locks }),
    onSaveNotice: (message) => { saveNotice = message; },
    share: options?.share !== undefined ? options.share : browserShare(browserWindow.navigator ?? navigator),
    save: options?.save ?? (async (file) => {
      startDownload({ document: ownerDocument, file });
      return "saved";
    }),
    now,
  });
  shell = mounted;
  if (storageNotice) shell.setRecentNotice(storageNotice);

  const destroyShell = shell.destroy;
  return { ...shell, destroy() {
    shell = null;
    reader.close();
    colorSchemeQuery.removeEventListener("change", onColorSchemeChange);
    themeController.destroy();
    destroyShell();
  } };
}

if (!import.meta.env?.VITEST) {
  if (import.meta.env.MODE === "phone" && phoneOf(document)) {
    void import("./phone-shell.ts").then(({ phoneOptions }) => bootApp(phoneOptions));
  } else {
    bootApp();
    void fetchAhead(latinHandwriting);
  }
}
