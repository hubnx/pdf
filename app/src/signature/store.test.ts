import { afterEach, expect, test, vi } from "vitest";
import { encodeRgbaToPng, pngHeaderByteLength } from "./png-export.ts";
import {
  createLocalSignatureStore,
  InvalidSignatureRecordError,
  SignatureStoreLimitError,
  type LocalKeyValueStorage,
  type NewSignature,
  type SavedSignatureRecord,
} from "./store.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function memoryStorage(): LocalKeyValueStorage {
  const values = new Map<string, string>();
  return {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

function picture(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  pixels.set([20, 30, 60, 255]);
  const pngBase64 = Buffer.from(encodeRgbaToPng({ width, height, pixels })).toString("base64");
  return { width, height, pngBase64 };
}

const signature: NewSignature = {
  label: "Initials",
  kind: "photo",
  ...picture(8, 4),
  createdAtIso: "2026-12-20T12:00:00Z",
};

test("local store saves, lists, renames, removes, and clears signatures", async () => {
  const storage = memoryStorage();
  storage.setItem("unrelated", "keep");
  const store = createLocalSignatureStore({ storage });
  expect(store.list()).toEqual([]);
  const first = await store.save(signature);
  expect(first).toMatchObject(signature);
  const second = await store.save({ ...signature, kind: "drawn" });

  const reopened = createLocalSignatureStore({ storage });
  expect(reopened.list()).toEqual([first, second]);
  expect(reopened.get(first.id)).toEqual(first);
  const renamed = await reopened.rename({ id: first.id, label: "Personal" });
  expect(renamed).toEqual({ ...first, label: "Personal" });
  expect(store.get(first.id)).toEqual(renamed);
  expect(await store.remove(first.id)).toBe(true);
  expect(await store.remove(first.id)).toBe(false);
  expect(reopened.get(first.id)).toBeNull();
  expect(reopened.list()).toEqual([second]);
  await reopened.clear();
  expect(store.list()).toEqual([]);
  expect(storage.getItem("unrelated")).toBe("keep");
});

test("when Web Locks are available, stores use the same lock for edits and clearing", async () => {
  const request = vi.fn(async (_name: string, apply: () => unknown) => apply());
  vi.stubGlobal("navigator", { locks: { request } });
  const storage = memoryStorage();
  const left = createLocalSignatureStore({ storage });
  const right = createLocalSignatureStore({ storage });
  const { id } = await left.save(signature);
  await right.rename({ id, label: "Work" });
  await left.remove(id);
  await right.clear();
  const names = request.mock.calls.map(([name]) => name);
  expect(names).toHaveLength(4);
  expect(new Set(names).size).toBe(1);
});

test("without Web Locks, changes run in order even after a failed write", async () => {
  vi.stubGlobal("navigator", {});
  const store = createLocalSignatureStore({ storage: memoryStorage(), maxRecords: 1 });
  await store.save(signature);
  const overflow = store.save(signature);
  const cleared = store.clear();
  const last = store.save({ ...signature, label: "Work" });
  await Promise.all([expect(overflow).rejects.toThrow(SignatureStoreLimitError), cleared, last]);
  expect(store.list()).toEqual([await last]);
});

test("two stores keep both renames when the second starts during the first write", async () => {
  const storage = memoryStorage();
  const left = createLocalSignatureStore({ storage });
  const right = createLocalSignatureStore({ storage });
  const first = await left.save(signature);
  const second = await right.save(signature);

  // A second window starts its change after the first has read the list.
  const write = storage.setItem;
  let otherRename: Promise<SavedSignatureRecord> | undefined;
  storage.setItem = (key, value) => {
    storage.setItem = write;
    otherRename = right.rename({ id: second.id, label: "Work" });
    write(key, value);
  };
  await left.rename({ id: first.id, label: "Personal" });
  await otherRename;
  expect(right.list()).toEqual([
    { ...first, label: "Personal" },
    { ...second, label: "Work" },
  ]);
});

test("a stale picture edit keeps another tab's rename", async () => {
  const storage = memoryStorage();
  const left = createLocalSignatureStore({ storage });
  const right = createLocalSignatureStore({ storage });
  const original = await left.save(signature);
  const renamed = await right.rename({ id: original.id, label: "Work" });
  const changes = picture(12, 6);
  const saved = await left.save({ ...original, changes });
  expect(saved).toEqual({ ...renamed, ...changes });
  expect(right.get(original.id)).toEqual(saved);
});

test("a stale label edit keeps another tab's picture and its dimensions", async () => {
  const storage = memoryStorage();
  const left = createLocalSignatureStore({ storage });
  const right = createLocalSignatureStore({ storage });
  const original = await left.save(signature);
  const replacement = picture(12, 6);
  await right.save({ id: original.id, changes: replacement });
  const saved = await left.save({ ...original, changes: { label: "Work" } });
  expect(saved).toEqual({ ...original, ...replacement, label: "Work" });
  expect(right.get(original.id)).toEqual(saved);
});

test("a later save in another store cannot restore a deleted signature", async () => {
  const storage = memoryStorage();
  const left = createLocalSignatureStore({ storage });
  const right = createLocalSignatureStore({ storage });
  const stale = await right.save(signature);
  await left.remove(stale.id);
  const second = await right.save(signature);
  await expect(right.save({ id: stale.id, changes: { label: "Work" } })).rejects.toThrow(InvalidSignatureRecordError);
  expect(left.list()).toEqual([second]);
});

test("saving a signature leaves the source photo out of local storage", async () => {
  const writes: string[] = [];
  const storage: LocalKeyValueStorage = {
    getItem: () => null,
    setItem(key, value) {
      writes.push(value);
    },
  };
  const input = { ...signature, sourcePhoto: "private camera image" };
  const saved = await createLocalSignatureStore({ storage }).save(input);
  expect(saved).toEqual({ ...signature, id: saved.id });
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toContain(input.sourcePhoto);
});

test("store enforces record count and payload size caps loudly", async () => {
  const store = createLocalSignatureStore({
    storage: memoryStorage(),
    maxRecords: 1,
    maxPngBase64Length: signature.pngBase64.length,
  });
  const first = await store.save(signature);
  await expect(store.save(signature)).rejects.toThrow(SignatureStoreLimitError);
  await expect(store.save({ id: first.id, changes: picture(80, 40) })).rejects.toThrow(SignatureStoreLimitError);
  expect(store.list()).toEqual([first]);

  await store.save({ id: first.id, changes: { label: "Updated" } });
  expect(store.list()).toEqual([{ ...first, label: "Updated" }]);
});

test("a damaged PNG header is refused on save and when reopening the store", async () => {
  const bytes = Buffer.from(signature.pngBase64, "base64");
  const checksumEnd = pngHeaderByteLength - 1;
  bytes[checksumEnd] = bytes[checksumEnd]! ^ 1;
  const damaged = { ...signature, pngBase64: bytes.toString("base64") };
  const storage = memoryStorage();
  const store = createLocalSignatureStore({ storage });
  await expect(store.save(damaged)).rejects.toThrow(InvalidSignatureRecordError);
  expect(store.list()).toEqual([]);

  storage.getItem = () => JSON.stringify([{ ...damaged, id: "saved" }]);
  expect(() => store.list()).toThrow(InvalidSignatureRecordError);
});

test("invalid records and blank renames are refused", async () => {
  const store = createLocalSignatureStore({ storage: memoryStorage() });
  for (const invalid of [
    { label: "" }, { pngBase64: " " }, { width: 0 }, { height: -1 },
    { width: NaN }, { height: Infinity }, { createdAtIso: "" },
  ]) {
    await expect(store.save({ ...signature, ...invalid })).rejects.toThrow(InvalidSignatureRecordError);
  }
  await expect(store.save({ id: " ", changes: { label: "Work" } })).rejects.toThrow(InvalidSignatureRecordError);
  expect(store.list()).toEqual([]);
  const first = await store.save(signature);
  await expect(store.rename({ id: first.id, label: "  " })).rejects.toThrow(InvalidSignatureRecordError);
  await expect(store.rename({ id: "missing", label: "Work" })).rejects.toThrow(InvalidSignatureRecordError);
  expect(store.list()).toEqual([first]);
});

test("saving refuses to overwrite damaged local data", async () => {
  for (const stored of ["{", "{}", "[null]", "[{}]"]) {
    const storage = { getItem: () => stored, setItem: () => expect.fail("Unexpected write") };
    const store = createLocalSignatureStore({ storage });
    await expect(store.save(signature)).rejects.toThrow(InvalidSignatureRecordError);
  }
});

test("a failed storage write surfaces the error and leaves the previous signature intact", async () => {
  const storage = memoryStorage();
  const store = createLocalSignatureStore({ storage });
  const first = await store.save(signature);
  const failure = new Error("Storage full");
  storage.setItem = () => { throw failure; };
  await expect(store.rename({ id: first.id, label: "Work" })).rejects.toThrow(failure);
  expect(store.get(first.id)).toEqual(first);
});
