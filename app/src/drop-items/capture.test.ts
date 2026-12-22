import { assert, expect, test, vi } from "vitest";
import { captureDrop, type CapturedDropItem } from "./capture.ts";

function makeFile(name: string) {
  return new File(["local content"], name, { lastModified: 1234 });
}

function makeTransfer({ items = [], files = [] }: {
  items?: Pick<DataTransferItem, "kind">[];
  files?: File[];
}) {
  const readFiles = vi.fn(() => files);
  const getData = vi.fn();
  const transfer = {
    items,
    get files() { return readFiles(); },
    getData,
  } as unknown as DataTransfer;
  return { transfer, readFiles, getData };
}

function expectOriginalFile(item: CapturedDropItem | undefined, file: File) {
  assert(item?.kind === "file");
  expect(item.file).toBe(file);
}

test("mixed text, file, URL and directory drops keep source order without reading their contents or counting files twice", () => {
  const file = makeFile("notes.txt");
  const byteReads = [
    vi.spyOn(file, "arrayBuffer"), vi.spyOn(file, "bytes"), vi.spyOn(file, "text"),
    vi.spyOn(file, "stream"), vi.spyOn(file, "slice"),
  ];
  const getAsString = vi.fn();
  const createReader = vi.fn();
  const fileItem = {
    kind: "file",
    webkitGetAsEntry: vi.fn(() => ({ isDirectory: false })),
    getAsFile: vi.fn(() => file),
  };
  const directory = {
    kind: "file",
    webkitGetAsEntry: vi.fn(() => ({ isDirectory: true, createReader })),
    getAsFile: vi.fn(),
  };
  const items = [
    { kind: "string", type: "text/plain", getAsString },
    fileItem,
    { kind: "string", type: "text/uri-list", getAsString },
    directory,
  ];
  const { transfer, readFiles, getData } = makeTransfer({ items, files: [file] });

  const snapshot = captureDrop({ transfer });
  items.length = 0;

  expect(snapshot).toEqual([
    { kind: "refused", reason: "not-file" },
    { kind: "file", file },
    { kind: "refused", reason: "not-file" },
    { kind: "refused", reason: "directory" },
  ]);
  expectOriginalFile(snapshot[1], file);
  expect(readFiles).not.toHaveBeenCalled();
  expect(getData).not.toHaveBeenCalled();
  expect(getAsString).not.toHaveBeenCalled();
  expect(fileItem.webkitGetAsEntry).toHaveBeenCalledOnce();
  expect(fileItem.getAsFile).toHaveBeenCalledOnce();
  expect(directory.webkitGetAsEntry).toHaveBeenCalledOnce();
  expect(directory.getAsFile).not.toHaveBeenCalled();
  expect(createReader).not.toHaveBeenCalled();
  for (const read of byteReads) expect(read).not.toHaveBeenCalled();
});

test("a null file is unavailable even when the files list offers a substitute", () => {
  const item = { kind: "file", webkitGetAsEntry: () => null, getAsFile: vi.fn(() => null) };
  const { transfer, readFiles } = makeTransfer({ items: [item], files: [makeFile("other.pdf")] });

  expect(captureDrop({ transfer })).toEqual([{ kind: "refused", reason: "unavailable" }]);
  expect(item.getAsFile).toHaveBeenCalledOnce();
  expect(readFiles).not.toHaveBeenCalled();
});

test("a missing entry API still allows getAsFile to supply the original file", () => {
  const file = makeFile("form.pdf");
  const item = { kind: "file", getAsFile: () => file };
  const { transfer } = makeTransfer({ items: [item] });

  expectOriginalFile(captureDrop({ transfer })[0], file);
});

test("the files-only fallback keeps the original order after the source list changes", () => {
  const first = makeFile("z.pdf");
  const second = makeFile("a.pdf");
  const files = [first, second];
  const { transfer } = makeTransfer({ files });

  const snapshot = captureDrop({ transfer });
  files.length = 0;

  expect(snapshot).toHaveLength(2);
  expectOriginalFile(snapshot[0], first);
  expectOriginalFile(snapshot[1], second);
});

test("duplicate names and repeated file objects each keep their own position", () => {
  const first = makeFile("copy.pdf");
  const second = makeFile("copy.pdf");
  const items = [first, second, first].map(file => ({
    kind: "file", webkitGetAsEntry: () => null, getAsFile: () => file,
  }));
  const { transfer } = makeTransfer({ items });

  const snapshot = captureDrop({ transfer });

  expect(snapshot).toHaveLength(3);
  expectOriginalFile(snapshot[0], first);
  expectOriginalFile(snapshot[1], second);
  expectOriginalFile(snapshot[2], first);
});

test("an empty drop or null transfer gives one empty refusal", () => {
  const { transfer } = makeTransfer({});
  const empty = [{ kind: "refused", reason: "empty" }];
  expect(captureDrop({ transfer })).toEqual(empty);
  expect(captureDrop({ transfer: null })).toEqual(empty);
});
