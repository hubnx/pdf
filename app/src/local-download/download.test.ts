// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { DownloadError, makeFile, startDownload } from "./download.ts";

function download({ document, ...copy }: { document: Document } & Parameters<typeof makeFile>[0]) {
  return startDownload({ document, file: makeFile(copy) });
}

function setup() {
  vi.useFakeTimers();
  const page = document.implementation.createHTMLDocument();
  const blobs: Blob[] = [];
  const clicks: { attached: boolean; download: string; href: string }[] = [];
  const create = vi.spyOn(URL, "createObjectURL").mockImplementation(blob => {
    if (!(blob instanceof Blob)) throw new TypeError("Expected a Blob.");
    blobs.push(blob);
    return "blob:local/" + blobs.length;
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ attached: this.parentNode === page.body, download: this.download, href: this.href });
  });
  const pdf = { document: page, kind: "pdf", bytes: Uint8Array.of(37), baseName: "contract" } as const;
  return { page, pdf, blobs, clicks, create, revoke, click };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("hands off just the PDF subarray in one attached click and removes the anchor immediately", async () => {
  const { page, pdf, clicks, blobs } = setup();
  const bytes = Uint8Array.of(99, 37, 80, 68, 70, 98).subarray(1, 5);
  expect(download({ ...pdf, bytes })).toEqual({ started: true });
  expect(clicks).toEqual([{ attached: true, download: "contract.pdf", href: "blob:local/1" }]);
  expect(page.body.querySelector("a")).toBeNull();

  bytes.fill(0);
  expect(blobs).toHaveLength(1);
  expect(blobs[0]!.type).toBe("application/pdf");
  expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(Uint8Array.of(37, 80, 68, 70));
});

it("passes a signature PNG through unchanged with a Unicode name", async () => {
  const { page, clicks, blobs } = setup();
  const bytes = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  download({ document: page, kind: "png", bytes, baseName: "  署名 É  " });
  expect(clicks).toEqual([{ attached: true, download: "署名 É.png", href: "blob:local/1" }]);
  expect(blobs[0]!.type).toBe("image/png");
  expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(bytes);
});

it.each([
  ["  ../private\\file\u0000\n\u007f\u0085  ", ".._private_file____.pdf"],
  ["", "download.pdf"],
  ["   ", "download.pdf"],
  ["\t\n", "download.pdf"],
  ["\tcontract\n", "contract.pdf"],
])("turns the stem %j into one usable filename", (baseName, filename) => {
  const { pdf, clicks } = setup();
  download({ ...pdf, baseName });
  expect(clicks[0]!.download).toBe(filename);
});

it("rejects empty bytes before creating an object URL or anchor", () => {
  const { page, pdf, create } = setup();
  const createElement = vi.spyOn(page, "createElement");
  expect(() => download({ ...pdf, bytes: new Uint8Array() })).toThrow(DownloadError);
  expect(create).not.toHaveBeenCalled();
  expect(createElement).not.toHaveBeenCalled();
});

it("keeps simultaneous downloads live for 60 seconds and revokes each URL once", () => {
  const { pdf, clicks, revoke } = setup();
  download(pdf);
  download(pdf);
  expect(clicks.map(click => click.href)).toEqual(["blob:local/1", "blob:local/2"]);
  expect(revoke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(59_999);
  expect(revoke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(revoke.mock.calls).toEqual([["blob:local/1"], ["blob:local/2"]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("removes the anchor and revokes immediately on a click failure without disclosing private details", () => {
  const { page, pdf, click, revoke } = setup();
  click.mockImplementationOnce(function (this: HTMLAnchorElement) {
    throw new Error(this.download + " " + this.href);
  });
  expect(() => download(pdf)).toThrow(expect.objectContaining({
    name: "DownloadError", message: "The download couldn't start.",
  }));
  expect(page.body.querySelector("a")).toBeNull();
  expect(revoke.mock.calls).toEqual([["blob:local/1"]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("revokes an allocated URL immediately if attaching the anchor fails", () => {
  const { page, pdf, click, revoke } = setup();
  vi.spyOn(page.body, "append").mockImplementationOnce(() => { throw new Error("Attachment failed"); });
  expect(() => download(pdf)).toThrow(DownloadError);
  expect(click).not.toHaveBeenCalled();
  expect(revoke.mock.calls).toEqual([["blob:local/1"]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("leaves no anchor or cleanup task if object URL creation fails", () => {
  const { page, pdf, create, click, revoke } = setup();
  create.mockImplementationOnce(() => { throw new Error("Creation failed"); });
  expect(() => download(pdf)).toThrow(DownloadError);
  expect(page.body.querySelector("a")).toBeNull();
  expect(click).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
