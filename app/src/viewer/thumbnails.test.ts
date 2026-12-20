import { expect, test } from "vitest";
import { createThumbnailController } from "./thumbnails.ts";

test("Rule: thumbnails render only the visible window plus overscan", async () => {
  const renderedPages: number[] = [];
  const controller = createThumbnailController({
    pageCount: 200,
    overscan: 2,
    renderThumbnail: async ({ pageNumber }) => {
      renderedPages.push(pageNumber);
    },
  });

  controller.setVisibleRange({ firstVisiblePage: 10, lastVisiblePage: 12 });
  await Promise.resolve();

  expect(renderedPages).toEqual([8, 9, 10, 11, 12, 13, 14]);
  const states = controller.getStates();
  expect(states).toHaveLength(200);
  expect(states[6]?.status).toBe("idle");
  expect(states[7]?.status).toBe("ready");
  expect(states[13]?.status).toBe("ready");
  expect(states[14]?.status).toBe("idle");
});

test("Rule: scrolling away aborts out-of-window thumbnail renders", () => {
  const signals = new Map<number, AbortSignal>();
  const controller = createThumbnailController({
    pageCount: 200,
    overscan: 2,
    renderThumbnail: ({ pageNumber, signal }) => {
      signals.set(pageNumber, signal);
      return new Promise<void>(() => {});
    },
  });

  controller.setVisibleRange({ firstVisiblePage: 1, lastVisiblePage: 3 });
  expect(signals.get(1)?.aborted).toBe(false);
  expect(signals.get(2)?.aborted).toBe(false);
  expect(signals.get(3)?.aborted).toBe(false);

  controller.setVisibleRange({ firstVisiblePage: 50, lastVisiblePage: 52 });
  expect(signals.get(1)?.aborted).toBe(true);
  expect(signals.get(2)?.aborted).toBe(true);
  expect(signals.get(3)?.aborted).toBe(true);
  expect(signals.get(50)?.aborted).toBe(false);

  controller.destroy();
  expect(signals.get(50)?.aborted).toBe(true);
});

test("Rule: selecting an out-of-bounds page fails loudly", () => {
  const controller = createThumbnailController({
    pageCount: 200,
    renderThumbnail: async () => {},
  });

  expect(controller.getSelectedPage()).toBe(1);
  controller.selectPage(42);
  expect(controller.getSelectedPage()).toBe(42);
  expect(controller.getStates()[41]?.selected).toBe(true);

  expect(() => controller.selectPage(0)).toThrow(RangeError);
  expect(() => controller.selectPage(201)).toThrow(RangeError);
  expect(() => controller.selectPage(1.5)).toThrow(RangeError);
});
