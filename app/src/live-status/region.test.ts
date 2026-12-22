// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStatusRegion } from "./region.ts";

it("the container's document creates one empty, polite, atomic status outside the layout and tab order", () => {
  const owner = document.implementation.createHTMLDocument();
  const container = owner.createElement("div");
  const createElement = vi.spyOn(owner, "createElement");
  createStatusRegion({ container });

  expect(createElement).toHaveBeenCalledOnce();
  expect(container.childNodes).toHaveLength(1);
  const region = container.querySelector<HTMLElement>('[role="status"]')!;
  expect(region.textContent).toBe("");
  expect(region.getAttribute("aria-live")).toBe("polite");
  expect(region.getAttribute("aria-atomic")).toBe("true");
  expect(region.hidden).toBe(false);
  expect(region.getAttribute("aria-hidden")).not.toBe("true");
  expect(region.tabIndex).toBe(-1);
  expect(region.style.display).not.toBe("none");
  expect(region.style.visibility).not.toBe("hidden");
  expect(region.style.position).toBe("absolute");
  expect(region.style.width).toBe("1px");
  expect(region.style.height).toBe("1px");
  expect(region.style.overflow).toBe("hidden");
  expect(region.style.clipPath).toBe("inset(50%)");
});

it("markup stays literal and the focused sibling survives creation, updates and removal", ({ onTestFinished }) => {
  const container = document.createElement("div");
  document.body.append(container);
  onTestFinished(() => container.remove());
  const button = document.createElement("button");
  container.append(button);
  button.focus();

  const status = createStatusRegion({ container });
  const region = container.querySelector('[role="status"]')!;
  const message = "<strong>Page 2</strong> &amp; 3";
  status.announce(message);
  expect(region.textContent).toBe(message);
  expect(region.childElementCount).toBe(0);
  expect(document.activeElement).toBe(button);
  status.clear();
  expect(region.textContent).toBe("");
  status.destroy();
  expect(container.childNodes).toHaveLength(1);
  expect(container.firstChild).toBe(button);
  expect(document.activeElement).toBe(button);
});

describe("repeated announcements", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function createRegionWithPendingRepeat() {
    const container = document.createElement("div");
    const status = createStatusRegion({ container });
    const region = container.querySelector('[role="status"]')!;
    status.announce("Page 2");
    expect(region.textContent).toBe("Page 2");
    status.announce("Page 2");
    return { container, status, region };
  }

  it("identical messages clear the region and write again in the next task", () => {
    const { status, region } = createRegionWithPendingRepeat();
    expect(region.textContent).toBe("");
    vi.advanceTimersByTime(0);
    expect(region.textContent).toBe("Page 2");
    status.announce("Page 2");
    expect(region.textContent).toBe("");
    vi.advanceTimersByTime(0);
    expect(region.textContent).toBe("Page 2");
  });

  it("another repeat before the next task leaves only one pending write", () => {
    const { status, region } = createRegionWithPendingRepeat();
    status.announce("Page 2");
    expect(region.textContent).toBe("");
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(region.textContent).toBe("Page 2");
  });

  it("a newer message replaces the pending repeat immediately and stays announced", () => {
    const { status, region } = createRegionWithPendingRepeat();
    status.announce("Page 3");
    expect(region.textContent).toBe("Page 3");
    vi.runAllTimers();
    expect(region.textContent).toBe("Page 3");
  });

  it("clear cancels the delayed announcement and allows the same message again immediately", () => {
    const { status, region } = createRegionWithPendingRepeat();
    status.clear();
    vi.runAllTimers();
    expect(region.textContent).toBe("");
    status.announce("Page 2");
    expect(region.textContent).toBe("Page 2");
  });

  it("destroy cancels the repeat and a retained handle cannot revive the node or affect a second region", () => {
    const { container, status, region } = createRegionWithPendingRepeat();
    const second = createStatusRegion({ container });
    const otherRegion = container.lastElementChild!;
    second.announce("Page 4");
    second.announce("Page 4");
    status.destroy();
    status.announce("Page 5");
    expect(region.textContent).toBe("");
    status.clear();
    status.destroy();
    vi.runAllTimers();
    expect(region.textContent).toBe("");
    expect(region.parentNode).toBeNull();
    expect(container.childNodes).toHaveLength(1);
    expect(container.firstChild).toBe(otherRegion);
    expect(otherRegion.textContent).toBe("Page 4");
  });
});
