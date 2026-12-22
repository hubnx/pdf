import { expect, test, vi } from "vitest";
import { readPageLabels } from "./page-labels.ts";

test("Roman front matter and a restart at 1 follow physical page order", async () => {
  const document = { pageCount: 3, getPageLabels: async () => ["i", "ii", "1"] };
  const labelFor = await readPageLabels({ document });

  expect(labelFor(1)).toBe("i");
  expect(labelFor(2)).toBe("ii");
  expect(labelFor(3)).toBe("1");
});

test("repeated labels keep their case and surrounding spaces", async () => {
  const document = { pageCount: 2, getPageLabels: async () => [" App-A ", " App-A "] };
  const labelFor = await readPageLabels({ document });

  expect(labelFor(1)).toBe(" App-A ");
  expect(labelFor(2)).toBe(" App-A ");
});

test("markup in a label remains literal text", async () => {
  const markup = "<b>Title & index</b>";
  const document = { pageCount: 1, getPageLabels: async () => [markup] };
  const labelFor = await readPageLabels({ document });

  expect(labelFor(1)).toBe(markup);
});

test("empty labels fall back to physical numbers while spaces are preserved", async () => {
  const document = { pageCount: 3, getPageLabels: async () => [" ", "", "A"] };
  const labelFor = await readPageLabels({ document });

  expect(labelFor(1)).toBe(" ");
  expect(labelFor(2)).toBe("2");
  expect(labelFor(3)).toBe("A");
});

test("documents without a label reader use decimal physical numbers", async () => {
  const labelFor = await readPageLabels({ document: { pageCount: 12 } });

  expect(labelFor(12)).toBe("12");
});

test("null labels fall back to physical numbers", async () => {
  const document = { pageCount: 2, getPageLabels: async () => null };
  const labelFor = await readPageLabels({ document });

  expect(labelFor(2)).toBe("2");
});

test("even without labels only whole pages within the document are valid", async () => {
  const labelFor = await readPageLabels({ document: { pageCount: 2 } });

  expect(() => labelFor(0)).toThrow(RangeError);
  expect(() => labelFor(1.5)).toThrow(RangeError);
  expect(() => labelFor(3)).toThrow(RangeError);
});

test("lookups of different and repeated pages share one label read", async () => {
  const getPageLabels = vi.fn(async () => ["a", "b"]);
  const labelFor = await readPageLabels({ document: { pageCount: 2, getPageLabels } });

  expect(labelFor(2)).toBe("b");
  expect(labelFor(1)).toBe("a");
  expect(labelFor(2)).toBe("b");
  expect(getPageLabels).toHaveBeenCalledTimes(1);
});

test("label read failures reach the caller unchanged", async () => {
  const failure = new Error("Page labels unavailable");
  const document = { pageCount: 1, getPageLabels: async () => { throw failure; } };

  await expect(readPageLabels({ document })).rejects.toBe(failure);
});
