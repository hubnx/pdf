import { createStoredList, type ListLock, type ListStorage, type StorageProblem } from "./stored-list.ts";

export type RecentFilesStorage = ListStorage;
export type RecentFilesLock = ListLock;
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

const errorMessages: Record<StorageProblem, string> = {
  corrupt: "Recent files storage was corrupt; the next file opened replaces it.",
  read: "Recent files storage could not be read.",
  save: "Recent files storage could not be saved.",
};

function isEntry(value: unknown): value is RecentFileEntry {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && item.id !== "" && typeof item.name === "string" && typeof item.openedAtIso === "string" && typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes);
}

export function createRecentFilesStore({ storage, locks, maxEntries = 10, onStorageError }: {
  storage: RecentFilesStorage;
  locks: RecentFilesLock | undefined;
  maxEntries?: number;
  onStorageError?: (error: Error) => void;
}): RecentFilesStore {
  const stored = createStoredList({
    key: recentFilesStorageKey, isItem: isEntry, storage, locks,
    onProblem(problem, cause) {
      const error = new RecentFilesStorageError(errorMessages[problem], cause === undefined ? undefined : { cause });
      if (onStorageError) onStorageError(error);
      else console.error(error.name, error.message);
    },
  });
  const list = () => stored.list().slice(0, maxEntries);
  return {
    list,
    async record({ id, name, openedAtIso, sizeBytes }) {
      await stored.change((base) => [{ id, name, openedAtIso, sizeBytes }, ...base.filter((item) => item.id !== id)].slice(0, maxEntries));
      return list();
    },
    async remove(id) {
      await stored.change((base) => base.filter((item) => item.id !== id));
      return list();
    },
    async clear() { await stored.change(() => []); },
  };
}
