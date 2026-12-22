import { expect, test, vi } from "vitest";
import {
  InvalidPdfError, PdfIncorrectPasswordError, PdfLoadFailedError, PdfPasswordRequiredError, PdfTooLargeError,
} from "./pdf-errors.ts";
import { hasPdfHeader, openPdfDocument } from "./pdf-loader.ts";

const encoder = new TextEncoder();

// A fixed AES-256 dictionary lets the same blank page exercise all three password outcomes.
const encryption = `<< /Filter /Standard /V 5 /R 6 /Length 256 /P -4
/CF << /StdCF << /AuthEvent /DocOpen /CFM /AESV3 /Length 32 >> >> /StmF /StdCF /StrF /StdCF
/O <009ec89f8958791a1abced364740477e0494726f1fff22f495ad226763d904177143fb70e2464f351f22c1ff1fcc83c3>
/OE <e26e14543e91352028b73be4bfc9b0fe95b403fecb8b861e700983d7ae0226ed>
/Perms <94d22628323727548a41b0ddc7fe6ce6>
/U <84c0fcd32126a2c16deb285b27448000f87b40f9d859a6fae6d670ed5e01c5f51e073f4ba2a18edb859607ce436346fe>
/UE <7edfe5b3b80891bb0eefc2d554bd8642d980d19adb482d6243207dca35cdb340> >>`;

function onePagePdf({ encryptionDictionary, catalogFragment = "" }: {
  encryptionDictionary?: string;
  catalogFragment?: string;
} = {}) {
  let pdf = "%PDF-1.7\n";
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${catalogFragment} >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 200] /Resources << >> >>",
  ];
  if (encryptionDictionary) objects.push(encryptionDictionary);
  const rows = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const start = pdf.length;
  const size = rows.length + 1;
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}`;
  const encrypt = encryptionDictionary ? "/Encrypt 4 0 R /ID [<1234><1234>]" : "";
  return encoder.encode(`${pdf}trailer\n<< /Size ${size} /Root 1 0 R ${encrypt} >>\nstartxref\n${start}\n%%EOF\n`);
}

test("valid PDF bytes open without detaching the caller's buffer and pages are one-based", async ({ onTestFinished }) => {
  vi.useFakeTimers({ now: 0, toFake: ["Date"] });
  onTestFinished(() => { vi.useRealTimers(); });
  const bytes = onePagePdf();
  const document = await openPdfDocument({ bytes, disableWorker: true });
  try {
    expect(document.pageCount).toBe(1);
    expect(bytes).toEqual(onePagePdf());
    await expect(document.getPage(0)).rejects.toThrow(RangeError);
    await expect(document.getPage(2)).rejects.toThrow(RangeError);
    const page = await document.getPage(1);
    expect(page.getViewport({ scale: 2 })).toMatchObject({ width: 200, height: 400 });
    // Text extraction consults the clock to decide when to yield.
    expect(vi.getMockedSystemTime()).toEqual(new Date(0));
    expect(await page.getTextItems()).toEqual([]);
    expect(await page.getAnnotations()).toEqual([]);
    expect(await document.getOutline()).toEqual([]);
    expect(await document.resolveDestinationPageNumber([{ num: 3, gen: 0 }, { name: "Fit" }])).toBe(1);
    expect(hasPdfHeader(await document.saveBytes())).toBe(true);
  } finally {
    await document.destroy();
  }
});

test("a lowercase Roman page label reaches the caller as i", async ({ onTestFinished }) => {
  const bytes = onePagePdf({ catalogFragment: "/PageLabels << /Nums [0 << /S /r >>] >>" });
  const document = await openPdfDocument({ bytes });
  onTestFinished(() => document.destroy());

  expect(await document.getPageLabels?.()).toEqual(["i"]);
});

test("a PDF without page labels returns null", async ({ onTestFinished }) => {
  const document = await openPdfDocument({ bytes: onePagePdf() });
  onTestFinished(() => document.destroy());

  expect(await document.getPageLabels?.()).toBeNull();
});

test("opening a Node Buffer leaves the caller's bytes intact", async () => {
  const bytes = Buffer.from(onePagePdf());
  const document = await openPdfDocument({ bytes });
  try {
    expect(document.pageCount).toBe(1);
    expect(bytes).toEqual(Buffer.from(onePagePdf()));
  } finally {
    await document.destroy();
  }
});

test("disabling a worker for one open never installs a main-thread handler for later opens", async () => {
  const bytes = onePagePdf();
  // Let Node cache its own worker before simulating a window.
  const first = await openPdfDocument({ bytes });
  await first.destroy();
  vi.stubGlobal("window", {});
  // Only importing the worker on the main thread can set this marker.
  const workerUrl = vi.spyOn(URL.prototype, "href", "get")
    .mockReturnValueOnce("data:text/javascript,window.workerLoaded = true");
  try {
    const document = await openPdfDocument({ bytes, disableWorker: true });
    await document.destroy();
    expect(window).not.toHaveProperty("workerLoaded");
  } finally {
    workerUrl.mockRestore();
    vi.unstubAllGlobals();
  }
});

test("the complete PDF header must fit within the first 1024 bytes", () => {
  expect(hasPdfHeader(encoder.encode(" ".repeat(1019) + "%PDF-"))).toBe(true);
  expect(hasPdfHeader(encoder.encode(" ".repeat(1020) + "%PDF-"))).toBe(false);
});

test("empty, non-PDF and oversized inputs fail before parsing", async () => {
  for (const text of ["", "plain text"]) {
    await expect(openPdfDocument({ bytes: encoder.encode(text) })).rejects.toThrow(InvalidPdfError);
  }
  await expect(openPdfDocument({ bytes: onePagePdf(), maxBytes: 10 })).rejects.toThrow(PdfTooLargeError);
});

test("password failures have typed errors that never echo the password", async () => {
  const bytes = onePagePdf({ encryptionDictionary: encryption });
  await expect(openPdfDocument({ bytes })).rejects.toThrow(PdfPasswordRequiredError);
  const password = "wrong-secret";
  const failure = openPdfDocument({ bytes, password });
  await expect(failure).rejects.toThrow(PdfIncorrectPasswordError);
  await expect(failure).rejects.toMatchObject({
    message: expect.not.stringContaining(password), userMessage: expect.not.stringContaining(password),
  });
  const document = await openPdfDocument({ bytes, password: "open-sesame" });
  await document.destroy();
});

test("unexpected load failures expose only a fixed message", async () => {
  const bytes = encoder.encode("%PDF-1.7\nbroken");
  await expect(openPdfDocument({ bytes, password: "secret" })).rejects.toEqual(new PdfLoadFailedError());
});
