import type { ThemeStorage } from "../theme/theme-controller.ts";

export type RecentFilesStorage = ThemeStorage;
export interface RecentFilesLock {
  request<T>(name: string, callback: () => T): Promise<Awaited<T>>;
}
export interface RecentFileEntry { id: string; name: string; openedAtIso: string; sizeBytes: number; }
export interface RecentFilesStore {
  list(): readonly RecentFileEntry[];
  record(entry: RecentFileEntry): Promise<readonly RecentFileEntry[]>;
  remove(id: string): Promise<readonly RecentFileEntry[]>;
  clear(): Promise<void>;
}

export const recentFilesStorageKey = "hubnx-pdf-recent-files";

export class RecentFilesStorageError extends Error {
  constructor(message: string, options?: ErrorOptions) { super(message, options); this.name = "RecentFilesStorageError"; }
}

const errorMessages = {
  corrupt: "Recent files storage was corrupt and has been reset.",
  read: "Recent files storage could not be read.",
  save: "Recent files storage could not be saved.",
};

function isEntry(value: unknown): value is RecentFileEntry {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.name === "string" && typeof item.openedAtIso === "string" && typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes);
}

type StorageRead = { kind: "ok"; entries: RecentFileEntry[] } | { kind: "corrupt" | "read"; cause?: unknown };

const fallbackLocks = new WeakMap<RecentFilesStorage, Promise<void>>();

function createFallbackLock(storage: RecentFilesStorage): RecentFilesLock {
  return {
    async request<T>(_name: string, callback: () => T): Promise<Awaited<T>> {
      const previous = fallbackLocks.get(storage) ?? Promise.resolve();
      let release!: () => void;
      const current = new Promise<void>((resolve) => { release = resolve; });
      const tail = previous.then(() => current);
      fallbackLocks.set(storage, tail);
      await previous;
      try {
        return await callback();
      } finally {
        release();
        if (fallbackLocks.get(storage) === tail) fallbackLocks.delete(storage);
      }
    },
  };
}

function resolveLock(storage: RecentFilesStorage, locks?: RecentFilesLock): RecentFilesLock {
  if (locks) return locks;
  try {
    if (globalThis.navigator?.locks) return globalThis.navigator.locks;
  } catch { /* Blocked navigator access falls back to an in-process queue. */ }
  return createFallbackLock(storage);
}

export function createRecentFilesStore(options: {
  storage: RecentFilesStorage;
  locks?: RecentFilesLock;
  maxEntries?: number;
  onStorageError?: (error: Error) => void;
}): RecentFilesStore {
  const { storage, onStorageError } = options;
  const maxEntries = options.maxEntries ?? 10;
  const lock = resolveLock(storage, options.locks);

  function report(kind: keyof typeof errorMessages, cause?: unknown): void {
    const error = new RecentFilesStorageError(errorMessages[kind], cause === undefined ? undefined : { cause });
    if (onStorageError) onStorageError(error);
    else console.error(error.name, error.message);
  }

  function readStorage(): StorageRead {
    let raw: string | null;
    try { raw = storage.getItem(recentFilesStorageKey); } catch (cause) { return { kind: "read", cause }; }
    if (raw === null) return { kind: "ok", entries: [] };
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.every(isEntry) ? { kind: "ok", entries: parsed.slice(0, maxEntries) } : { kind: "corrupt" };
    } catch (cause) {
      return { kind: "corrupt", cause };
    }
  }

  let entries: RecentFileEntry[] = [];
  const initial = readStorage();
  if (initial.kind === "ok") entries = initial.entries;
  else {
    if (initial.kind === "corrupt") try { storage.setItem(recentFilesStorageKey, "[]"); } catch { /* Reported below. */ }
    report(initial.kind, initial.cause);
  }

  // Serialize read-modify-write under a cross-tab lock so concurrent tabs cannot overwrite each other's additions.
  function applyChangeUnlocked(update: (current: RecentFileEntry[]) => RecentFileEntry[]): RecentFileEntry[] {
    const stored = readStorage();
    if (stored.kind === "read") { report("read", stored.cause); return [...entries]; }
    const base = stored.kind === "ok" ? stored.entries : [];
    const next = update(base);
    try {
      storage.setItem(recentFilesStorageKey, JSON.stringify(next));
      entries = next;
      if (stored.kind === "corrupt") report("corrupt", stored.cause);
    } catch (cause) {
      if (stored.kind === "ok") entries = base;
      report("save", cause);
    }
    return [...entries];
  }

  async function applyChange(update: (current: RecentFileEntry[]) => RecentFileEntry[]): Promise<RecentFileEntry[]> {
    try {
      return await lock.request(recentFilesStorageKey, () => applyChangeUnlocked(update));
    } catch (cause) {
      report("save", cause);
      return [...entries];
    }
  }

  return {
    list() { const stored = readStorage(); if (stored.kind === "ok") entries = stored.entries; return [...entries]; },
    record: (entry) => applyChange((base) => [entry, ...base.filter((item) => item.id !== entry.id)].slice(0, maxEntries)),
    remove: (id) => applyChange((base) => base.filter((item) => item.id !== id)),
    clear: async () => { await applyChange(() => []); },
  };
}
