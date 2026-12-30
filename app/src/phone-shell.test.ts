// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { form } from "./document/form-fixture.ts";

const native = vi.hoisted(() => ({
  onOpened: vi.fn(), save: vi.fn(), share: vi.fn(), loaded: vi.fn(),
}));
vi.mock("@hubnx/phone", () => {
  native.loaded();
  return { ...native, get phone() { return document.documentElement.dataset.phone; } };
});
// The launch file must make it through the PDF reader. Only drawing the pages needs a display.
vi.mock("./viewer/page-view.ts", () => ({
  showPages: () => ({
    focus() {}, destroy() {},
    marks: { getState: () => ({ tool: null, canUndo: false, canRedo: false }), finishEditing() {} },
  }),
}));

beforeEach(() => {
  vi.stubEnv("VITEST", "");
  vi.stubEnv("MODE", "phone");
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  delete document.documentElement.dataset.phone;
  document.body.replaceChildren();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.clearAllMocks();
});

test("starting in a browser leaves the shell unloaded and links to the site", async () => {
  await import("./main.ts");
  await vi.dynamicImportSettled();
  expect(document.querySelector("header a")?.getAttribute("href")).toBe("https://pdf.hubnx.com/");
  expect(document.querySelector('footer a[href="https://pdf.hubnx.com/feedback/"]')).toBeTruthy();
  expect(native.loaded).not.toHaveBeenCalled();
});

test.each(["ios", "android"])("starting on %s hears the launch file and uses local links", async kind => {
  document.documentElement.dataset.phone = kind;
  const file = new File([form()], "Invitation.pdf", { type: "application/pdf" });
  native.onOpened.mockImplementationOnce(async heard => heard(Promise.resolve(file)));
  await import("./main.ts");
  await vi.waitFor(() => expect(document.querySelector(".reader-pages")).toBeTruthy(), { timeout: 10_000 });
  expect(document.querySelector(".document-filename")?.textContent).toBe(file.name);
  expect(native.onOpened).toHaveBeenCalledOnce();
  expect(document.querySelector(".product-link")?.textContent).toBe("hubnx PDF");
  expect(document.querySelector("header a")).toBeNull();
  expect(Array.from(document.querySelectorAll("footer a"), a => a.getAttribute("href")))
    .toEqual(["/about/", "mailto:pdf@hubnx.com", "/privacy/", "/terms/", "/licenses/"]);
  expect(document.querySelector('footer a[href^="mailto:"]')?.textContent).toBe("pdf@hubnx.com");
  document.querySelector<HTMLButtonElement>("header button")!.click();
  await vi.waitFor(() => expect(document.querySelector("footer")?.hidden).toBe(false), { timeout: 10_000 });
});

test.each([["android", "in-downloads"], ["ios", "saved"]])("%s saves only on confirmation and never promises delivery", async (kind, saved) => {
  document.documentElement.dataset.phone = kind;
  const { phoneOptions } = await import("./phone-shell.ts");
  const file = new File(["%PDF-1.7"], "Invitation.pdf");
  native.save.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("full"));
  expect(await phoneOptions.save(file)).toBe(saved);
  expect(native.save).toHaveBeenCalledWith(file);
  expect(await phoneOptions.save(file)).toBe("dismissed");
  await expect(phoneOptions.save(file)).rejects.toThrow("full");
  native.share.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("failed"));
  expect(await phoneOptions.share(file)).toBe("unknown");
  expect(native.share).toHaveBeenCalledWith({ files: [file] });
  await expect(phoneOptions.share(file)).rejects.toThrow("failed");
});
