import { expect, test, vi } from "vitest";
import { inspectDroppedFiles } from "./inspect.ts";

test("a PDF header alone makes a suffixless file with an unrelated MIME type a candidate", async () => {
  const file = new File(["%PDF-1.7"], "scan", { type: "text/plain", lastModified: 0 });
  expect(await inspectDroppedFiles({ files: [file] })).toEqual([{ kind: "candidate", file }]);
});

test("a PDF name and MIME type cannot replace a missing header", async () => {
  const file = new File(["plain text"], "scan.pdf", { type: "application/pdf", lastModified: 0 });
  expect(await inspectDroppedFiles({ files: [file] })).toEqual([{ kind: "refused", file, reason: "not-pdf" }]);
});

test("the complete marker must fit in the loader's header window even when the block contains more", async () => {
  const complete = new File([" ".repeat(1019), "%PDF-"], "complete", { lastModified: 0 });
  const clipped = new File([" ".repeat(1020), "%PDF-"], "clipped", { lastModified: 0 });
  expect(await inspectDroppedFiles({ files: [complete, clipped] })).toEqual([
    { kind: "candidate", file: complete },
    { kind: "refused", file: clipped, reason: "not-pdf" },
  ]);
});

test("the size limit is inclusive and empty or oversized files are refused without reads", async () => {
  const empty = new File([], "empty", { lastModified: 0 });
  const exact = new File(["%PDF-1.7"], "exact", { lastModified: 0 });
  const over = new File(["%PDF-1.7\n"], "over", { lastModified: 0 });
  const refused = [empty, over].map(file => ({
    slice: vi.spyOn(file, "slice"),
    read: vi.spyOn(file, "arrayBuffer"),
  }));

  expect(await inspectDroppedFiles({ files: [empty, exact, over], maxBytes: exact.size })).toEqual([
    { kind: "refused", file: empty, reason: "empty" },
    { kind: "candidate", file: exact },
    { kind: "refused", file: over, reason: "too-large" },
  ]);
  for (const { slice, read } of refused) {
    expect(slice).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  }
});

test("a large candidate requires only the first 4 KiB", async () => {
  const file = new File(["%PDF-1.7", new Uint8Array(1024 * 1024)], "large", { lastModified: 0 });
  const slice = vi.spyOn(file, "slice");
  const read = vi.spyOn(file, "arrayBuffer");

  expect(await inspectDroppedFiles({ files: [file] })).toEqual([{ kind: "candidate", file }]);
  expect(slice).toHaveBeenCalledExactlyOnceWith(0, 4096);
  expect(read).not.toHaveBeenCalled();
});

test("a failed read finishes before the next file starts and preserves each file's identity and order", async () => {
  const files = [
    new File(["%PDF-"], "scan", { lastModified: 0 }),
    new File(["%PDF-"], "scan", { lastModified: 0 }),
    new File(["%PDF-"], "scan", { lastModified: 0 }),
  ] as const;
  const [first, unreadable, last] = files;
  const block = unreadable.slice();
  vi.spyOn(unreadable, "slice").mockReturnValue(block);
  const readFailed = vi.fn();
  vi.spyOn(block, "arrayBuffer").mockImplementation(async () => {
    await Promise.resolve();
    readFailed();
    throw new Error("Read failed");
  });
  const lastSlice = vi.spyOn(last, "slice");

  const results = await inspectDroppedFiles({ files });
  expect(readFailed).toHaveBeenCalledBefore(lastSlice);
  expect(results).toEqual([
    { kind: "candidate", file: first },
    { kind: "refused", file: unreadable, reason: "unreadable" },
    { kind: "candidate", file: last },
  ]);
  results.forEach((result, index) => expect(result.file).toBe(files[index]));
});

test("an empty batch returns no results", async () => {
  expect(await inspectDroppedFiles({ files: [] })).toEqual([]);
});
