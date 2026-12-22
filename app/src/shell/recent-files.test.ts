import { expect, test, vi } from "vitest";
import {
  createRecentFilesStore,
  RecentFilesStorageError,
  recentFilesStorageKey,
  type RecentFileEntry,
  type RecentFilesLock,
  type RecentFilesStorage,
} from "./recent-files.ts";

function memoryLocks(): RecentFilesLock & { requestedNames: string[] } {
  const queues = new Map<string, Promise<void>>();
  const requestedNames: string[] = [];
  return {
    requestedNames,
    async request<T>(name: string, callback: () => T): Promise<Awaited<T>> {
      requestedNames.push(name);
      const previous = queues.get(name) ?? Promise.resolve();
      let release!: () => void;
      const current = new Promise<void>((resolve) => { release = resolve; });
      const tail = previous.then(() => current);
      queues.set(name, tail);
      await previous;
      try { return await callback(); }
      finally { release(); if (queues.get(name) === tail) queues.delete(name); }
    },
  };
}

function memoryStorage(initial?: string): RecentFilesStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  if (initial !== undefined) items.set(recentFilesStorageKey, initial);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
  };
}

function entry(id: string, name = `${id}.pdf`): RecentFileEntry {
  return { id, name, openedAtIso: "2026-12-20T12:00:00.000Z", sizeBytes: 1024 };
}

test("Rule: recent files stay deduplicated, ordered newest-first, and bounded", async () => {
  const storage = memoryStorage();
  const store = createRecentFilesStore({ storage, locks: undefined, maxEntries: 3 });

  await store.record(entry("a"));
  await store.record(entry("b"));
  await store.record(entry("c"));
  expect(store.list().map((item) => item.id)).toEqual(["c", "b", "a"]);

  const moved = await store.record(entry("a", "a-renamed.pdf"));
  expect(moved.map((item) => item.id)).toEqual(["a", "c", "b"]);
  expect(moved[0]?.name).toBe("a-renamed.pdf");

  await store.record(entry("d"));
  expect(store.list().map((item) => item.id)).toEqual(["d", "a", "c"]);

  const reloaded = createRecentFilesStore({ storage, locks: undefined, maxEntries: 3 });
  expect(reloaded.list().map((item) => item.id)).toEqual(["d", "a", "c"]);

  await reloaded.remove("a");
  expect(reloaded.list().map((item) => item.id)).toEqual(["d", "c"]);

  await reloaded.clear();
  expect(reloaded.list()).toEqual([]);
});

test.each(["{not-valid-json", '{"not":"an-array"}', '[{"id":123}]'])(
  "Rule: corrupt storage (%j) is reported, and only the next change, inside the lock, replaces it",
  async (corruptPayload) => {
    const storage = memoryStorage(corruptPayload);
    const onStorageError = vi.fn();

    const locks = memoryLocks();
    const store = createRecentFilesStore({ storage, locks, onStorageError });
    expect(store.list()).toEqual([]);
    expect(storage.items.get(recentFilesStorageKey)).toBe(corruptPayload);
    expect(onStorageError).toHaveBeenCalledTimes(1);
    expect(onStorageError.mock.calls[0]?.[0]).toBeInstanceOf(RecentFilesStorageError);

    await store.record(entry("a"));
    expect(locks.requestedNames).toEqual([recentFilesStorageKey]);
    expect(createRecentFilesStore({ storage, locks }).list().map((item) => item.id)).toEqual(["a"]);
  },
);

test("Rule: only a file's name, size and times are kept, never anything else about it", async () => {
  const storage = memoryStorage();
  const withContents = { ...entry("a"), contents: "%PDF-1.7" };
  await createRecentFilesStore({ storage, locks: undefined }).record(withContents);
  expect(JSON.parse(storage.items.get(recentFilesStorageKey)!)).toEqual([entry("a")]);
});

test("Rule: concurrent writes from two tabs are serialized so neither overwrites the other's additions", async () => {
  const backing = memoryStorage();
  const locks = memoryLocks();
  let armed = false;
  let tabBWrite: Promise<readonly RecentFileEntry[]> | undefined;
  const tabAStorage: RecentFilesStorage = {
    getItem: (key) => {
      const value = backing.getItem(key);
      if (armed) {
        armed = false;
        tabBWrite = tabB.record(entry("b"));
      }
      return value;
    },
    setItem: (key, value) => backing.setItem(key, value),
  };
  const tabA = createRecentFilesStore({ storage: tabAStorage, locks, maxEntries: 5 });
  const tabB = createRecentFilesStore({ storage: backing, locks, maxEntries: 5 });

  armed = true;
  const tabAWrite = tabA.record(entry("a"));
  await tabAWrite;
  expect(tabBWrite).toBeDefined();
  await tabBWrite;

  const stored = JSON.parse(backing.items.get(recentFilesStorageKey) ?? "[]") as RecentFileEntry[];
  expect(stored.map((item) => item.id)).toEqual(["b", "a"]);
  expect(tabA.list().map((item) => item.id)).toEqual(["b", "a"]);
  expect(tabB.list().map((item) => item.id)).toEqual(["b", "a"]);
  expect(locks.requestedNames).toEqual([recentFilesStorageKey, recentFilesStorageKey]);
});

test("Rule: changes read the latest stored list so two tabs keep each other's entries", async () => {
  const storage = memoryStorage();
  const tabA = createRecentFilesStore({ storage, locks: undefined, maxEntries: 5 });
  const tabB = createRecentFilesStore({ storage, locks: undefined, maxEntries: 5 });

  await tabA.record(entry("a"));
  await tabB.record(entry("b"));
  expect(tabB.list().map((item) => item.id)).toEqual(["b", "a"]);
  expect(tabA.list().map((item) => item.id)).toEqual(["b", "a"]);

  await tabA.remove("a");
  expect(tabB.list().map((item) => item.id)).toEqual(["b"]);
  expect(tabA.list().map((item) => item.id)).toEqual(["b"]);
});

test("Rule: storage failures keep memory and storage consistent and report the error", async () => {
  const backing = memoryStorage();
  let failWrites = false;
  let failReads = false;
  const storage: RecentFilesStorage = {
    getItem: (key) => {
      if (failReads) throw new DOMException("Blocked", "SecurityError");
      return backing.getItem(key);
    },
    setItem: (key, value) => {
      if (failWrites) throw new DOMException("Quota exceeded", "QuotaExceededError");
      backing.setItem(key, value);
    },
  };
  const onStorageError = vi.fn();
  const store = createRecentFilesStore({ storage, locks: undefined, onStorageError });
  await store.record(entry("a"));

  // Block storage reads while inspecting memory so list() cannot mask an incorrect in-memory mutation.
  const cachedIds = () => {
    const previous = failReads;
    failReads = true;
    try { return store.list().map((item) => item.id); }
    finally { failReads = previous; }
  };

  failWrites = true;
  expect((await store.record(entry("b"))).map((item) => item.id)).toEqual(["a"]);
  expect(cachedIds()).toEqual(["a"]);
  expect(JSON.parse(backing.items.get(recentFilesStorageKey) ?? "[]").map((item: RecentFileEntry) => item.id)).toEqual(["a"]);

  expect((await store.remove("a")).map((item) => item.id)).toEqual(["a"]);
  expect(cachedIds()).toEqual(["a"]);

  await store.clear();
  expect(cachedIds()).toEqual(["a"]);

  failReads = true;
  expect((await store.record(entry("c"))).map((item) => item.id)).toEqual(["a"]);
  expect(store.list().map((item) => item.id)).toEqual(["a"]);
  expect(onStorageError).toHaveBeenCalledTimes(4);
  for (const [error] of onStorageError.mock.calls) {
    expect(error).toBeInstanceOf(RecentFilesStorageError);
  }
});
