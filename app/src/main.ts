/// <reference types="vite/client" />
import "./theme/tokens.css";
import "./shell/app-shell.css";
import { createThemeController, type ThemeStorage } from "./theme/theme-controller.ts";
import { createReader } from "./reader/reader.ts";
import { mountAppShell, type AppShell } from "./shell/app-shell.ts";
import { createRecentFilesStore, type RecentFilesLock, type RecentFilesStorage } from "./shell/recent-files.ts";
import { createSignatures } from "./signature/saved.ts";
import { words } from "./words.ts";

class AppMountError extends Error {
  constructor(message: string) { super(message); this.name = "AppMountError"; }
}

type AppWindow = Pick<Window, "document" | "matchMedia" | "localStorage"> & {
  navigator?: { locks?: RecentFilesLock | null };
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

function createSafeThemeStorage(storage: RecentFilesStorage): ThemeStorage {
  return {
    getItem: (key) => { try { return storage.getItem(key); } catch { return null; } },
    setItem: (key, value) => { try { storage.setItem(key, value); } catch { /* Keep theme in memory for this session. */ } },
  };
}

export function bootApp(options?: { container?: HTMLElement; browserWindow?: AppWindow; now?: () => Date }): AppShell {
  const browserWindow = options?.browserWindow ?? window;
  const ownerDocument = options?.container?.ownerDocument ?? browserWindow.document;
  const now = options?.now ?? (() => new Date());
  ownerDocument.title = words.appTitle;

  const container = options?.container ?? ownerDocument.getElementById("app");
  if (!container) throw new AppMountError("Expected #app mount container in index.html.");

  const rawStorage = readBrowserStorage(browserWindow);
  const colorSchemeQuery = browserWindow.matchMedia("(prefers-color-scheme: dark)");
  const themeController = createThemeController({
    storage: createSafeThemeStorage(rawStorage),
    systemPrefersDark: () => colorSchemeQuery.matches,
    applyTheme: (theme) => { ownerDocument.documentElement.dataset.theme = theme; },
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

  const openFile = async (file: File) => {
    mounted.showDocument({ fileName: file.name });
    const result = await reader.open(file);
    if (result.status === "failed") mounted.showStart({ message: result.message });
    if (result.status === "cancelled") mounted.showStart();
    if (result.status !== "open") return;
    await recentFiles.record({ id: `${file.name}:${file.size}:${file.lastModified}`, name: file.name, openedAtIso: now().toISOString(), sizeBytes: file.size });
  };
  const mounted = mountAppShell({
    container,
    recentFiles,
    initialThemePreference: themeController.getPreference(),
    onThemeChange: (preference) => themeController.setPreference(preference),
    onOpenFile: (file) => { void openFile(file); },
    // A browser gives no way back to a file by its name, so the person picks it again.
    onOpenRecent: (entry) => { mounted.showStart({ message: words.start.chooseAgain(entry.name) }); mounted.chooseFile(); },
    onCloseDocument: () => reader.close(),
  });
  const reader = createReader({
    container: mounted.getViewportElement(),
    fillAndSign: mounted.getTabPanelElement("fill-and-sign"),
    signatures: createSignatures({ storage: rawStorage, locks }),
    now,
  });
  shell = mounted;
  if (storageNotice) shell.setRecentNotice(storageNotice);

  const destroyShell = shell.destroy;
  return { ...shell, destroy() { reader.close(); colorSchemeQuery.removeEventListener("change", onColorSchemeChange); destroyShell(); } };
}

if (!import.meta.env?.VITEST) bootApp();
