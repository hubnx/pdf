// A short list in the browser's own storage, safe with several tabs open: each change reads, edits and writes in one step.
import type { ThemeStorage } from "../theme/theme-controller.ts";

export type ListStorage = ThemeStorage;
export interface ListLock {
  request<T>(name: string, callback: () => T): Promise<Awaited<T>>;
}
export type StorageProblem = "corrupt" | "read" | "save";

export interface StoredList<Item> {
  list(): readonly Item[];
  /** Answers whether the change was kept. */
  change(update: (current: readonly Item[]) => readonly Item[]): Promise<boolean>;
}

type StorageRead<Item> = { kind: "ok" | "corrupt"; items: readonly Item[]; cause?: unknown } | { kind: "read"; cause: unknown };

export function createStoredList<Item>({ key, isItem, storage, locks, onProblem }: {
  key: string;
  isItem: (value: unknown) => value is Item;
  storage: ListStorage;
  /** Keeps two tabs from overwriting each other's changes. Undefined only in a browser that has none (before 2022). */
  locks: ListLock | undefined;
  onProblem: (problem: StorageProblem, cause?: unknown) => void;
}): StoredList<Item> {
  function parse(raw: string): StorageRead<Item> {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return { kind: "corrupt", items: [] };
      // One broken item doesn't take the others with it.
      const good = parsed.filter(isItem);
      return { kind: good.length === parsed.length ? "ok" : "corrupt", items: good };
    } catch (cause) {
      return { kind: "corrupt", items: [], cause };
    }
  }
  function read(): StorageRead<Item> {
    try {
      const raw = storage.getItem(key);
      return raw === null ? { kind: "ok", items: [] } : parse(raw);
    } catch (cause) {
      return { kind: "read", cause };
    }
  }

  /** What the list was when it could last be read. */
  let items: readonly Item[] = [];
  const initial = read();
  if (initial.kind !== "read") items = initial.items;
  // A corrupt list stays as it is until the next change replaces it, inside the lock: writing here could erase a list
  // another tab has just repaired.
  if (initial.kind !== "ok") onProblem(initial.kind, initial.cause);

  function changeUnlocked(update: (current: readonly Item[]) => readonly Item[]): boolean {
    const stored = read();
    if (stored.kind === "read") { onProblem("read", stored.cause); return false; }
    items = stored.items;
    const raw = JSON.stringify(update(items));
    const next = parse(raw);
    // An item that can't be read back would be lost at the next start.
    if (next.kind !== "ok") { onProblem("save"); return false; }
    storage.setItem(key, raw);
    items = next.items;
    if (stored.kind === "corrupt") onProblem("corrupt", stored.cause);
    return true;
  }

  return {
    list() {
      const stored = read();
      if (stored.kind !== "read") items = stored.items;
      return [...items];
    },
    async change(update) {
      try {
        return locks ? await locks.request(key, () => changeUnlocked(update)) : changeUnlocked(update);
      } catch (cause) {
        onProblem("save", cause);
        return false;
      }
    },
  };
}
