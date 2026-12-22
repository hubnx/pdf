import { expect, onTestFinished, test, vi } from "vitest";
import type { ListLock } from "../shell/stored-list.ts";
import { createSignatures, signaturesStorageKey, type NewSignature } from "./saved.ts";
import { longestInkSide } from "./trace.ts";

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
}
const signature = (name: string): NewSignature => ({
  use: "signature", description: `Signature: ${name}`, colour: "#124191",
  ink: { edges: [Float32Array.of(0, 1.25, 10.04, 1, 10, 9)], width: 10.5, height: 9 },
});

test("Rule: a kept signature comes back as it was, in the order made, until it is removed", async () => {
  const storage = memoryStorage();
  const kept = await createSignatures({ storage, locks: undefined }).keep(signature("Ada Lovelace"));
  await createSignatures({ storage, locks: undefined }).keep({ ...signature("AL"), use: "initials" });

  const signatures = createSignatures({ storage, locks: undefined });
  expect(signatures.list().map(({ use }) => use)).toEqual(["signature", "initials"]);
  const [first] = signatures.list();
  expect(first).toMatchObject({ id: kept!.id, description: "Signature: Ada Lovelace", colour: "#124191", ink: { width: 10.5, height: 9 } });
  expect(first!.ink.edges[0]).toBeInstanceOf(Float32Array);
  [0, 1.3, 10, 1, 10, 9].forEach((value, index) => expect(first!.ink.edges[0]![index]).toBeCloseTo(value));

  expect(await signatures.remove(kept!.id)).toBe(true);
  expect(signatures.list().map(({ use }) => use)).toEqual(["initials"]);
});

test("Rule: signatures can also be kept where the app is served without encryption, each under a name of its own", async () => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const signatures = createSignatures({ storage: memoryStorage(), locks: undefined });
  const [one, other] = [await signatures.keep(signature("Ada Lovelace")), await signatures.keep(signature("AL"))];
  expect(one!.id).not.toBe(other!.id);
});

test("Rule: the widest ink a typed name makes can be kept", async () => {
  const wide = { edges: [Float32Array.of(0, 0, longestInkSide, 0, longestInkSide, 90)], width: longestInkSide, height: 90 };
  expect(await createSignatures({ storage: memoryStorage(), locks: undefined }).keep({ ...signature("Ada Lovelace"), ink: wide })).not.toBeNull();
});

test("Rule: what is kept is the signature as it was given, however long another tab holds the list", async () => {
  const storage = memoryStorage();
  let otherTabIsDone = () => {};
  const otherTab = new Promise<void>((resolve) => { otherTabIsDone = resolve; });
  const locks: ListLock = { async request<T>(_: string, callback: () => T): Promise<Awaited<T>> { await otherTab; return await callback(); } };
  const signatures = createSignatures({ storage, locks });
  const given = signature("Ada Lovelace");
  const keeping = signatures.keep(given);
  given.colour = "#000000";
  given.ink.edges[0]!.fill(0);
  otherTabIsDone();
  const kept = await keeping;
  expect(kept).toMatchObject({ colour: "#124191" });
  expect([...kept!.ink.edges[0]!]).toEqual([...Float32Array.of(0, 1.3, 10, 1, 10, 9)]);
  expect(signatures.list()).toEqual([kept]);
});

test("Rule: a device that keeps nothing says so, and no signature reaches the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const full = { getItem: () => null, setItem: () => { throw new DOMException("Ada Lovelace", "QuotaExceededError"); } };
  expect(await createSignatures({ storage: full, locks: undefined }).keep(signature("Ada Lovelace"))).toBeNull();
  expect(log.mock.calls).toEqual([["signatures.storage", "save"]]);
  log.mockRestore();
});

test("Rule: a signature that couldn't be read back isn't kept, and one broken item doesn't take the others with it", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const storage = memoryStorage();
  const signatures = createSignatures({ storage, locks: undefined });
  await signatures.keep(signature("a"));
  const missing: Float32Array[] = [];
  missing[1] = Float32Array.of(0, 0, 9, 0, 9, 9);
  for (const edges of [[Float32Array.of(0, 0, 9, 0, 9, Number.NaN)], missing]) {
    expect(await signatures.keep({ ...signature("broken"), ink: { edges, width: 9, height: 9 } })).toBeNull();
  }
  const [good] = JSON.parse(storage.items.get(signaturesStorageKey)!) as unknown[];
  storage.setItem(signaturesStorageKey, JSON.stringify([good, { id: "broken" }]));
  await signatures.keep(signature("b"));
  expect(signatures.list().map(({ description }) => description)).toEqual(["Signature: a", "Signature: b"]);
  log.mockRestore();
});

test.each([
  ["a colour that could carry styles", { colour: "red;background:url(//x)" }],
  ["an unknown use", { use: "stamp" }],
  ["ink with no edges", { ink: { edges: [], width: 1, height: 1 } }],
  ["an edge that isn't numbers", { ink: { edges: [[0, 1, 2, null, 4, 5]], width: 1, height: 1 } }],
  ["a point too far out to draw", { ink: { edges: [[0, 1, 2, 1e39, 4, 5]], width: 1, height: 1 } }],
])("Rule: a list changed outside the app isn't trusted: %s", (_, change) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const storage = memoryStorage();
  const good = { ...signature("a"), id: "a", ink: { edges: [[0, 1, 2, 3, 4, 5]], width: 1, height: 1 } };
  storage.setItem(signaturesStorageKey, JSON.stringify([good]));
  expect(createSignatures({ storage, locks: undefined }).list()).toHaveLength(1);
  storage.setItem(signaturesStorageKey, JSON.stringify([{ ...good, ...change }]));
  expect(createSignatures({ storage, locks: undefined }).list()).toEqual([]);
  log.mockRestore();
});
