import { getDocument, GlobalWorkerOptions, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import { build, type Rolldown } from "vite";
import { afterEach, expect, test, vi } from "vitest";
import { fetchAhead, openPdfDocument } from "./pdf-loader.ts";
import { pdfjsFiles } from "./pdfjs-files.ts";

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", async (importOriginal) => {
  const pdfjs = await importOriginal<typeof import("pdfjs-dist/legacy/build/pdf.mjs")>();
  return { ...pdfjs, getDocument: vi.fn(pdfjs.getDocument) };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What openPdfDocument passes to pdf.js in a browser that runs the built app. */
async function toldPdfjs() {
  vi.stubEnv("DEV", false);
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { baseURI: "https://pdf.example/app/" });
  vi.mocked(getDocument).mockReturnValueOnce({ promise: Promise.resolve({ numPages: 1, getPage: async () => {} }) } as never);
  await openPdfDocument({ bytes: new TextEncoder().encode("%PDF-1.7") });
  return vi.mocked(getDocument).mock.lastCall![0] as Record<string, unknown>;
}

/** What is fetched before a PDF is opened. The connection fails for the first file. */
async function fetchedAhead(files: readonly string[]) {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (address: string) => {
    if (fetched.push(address) === 1) throw new TypeError("no connection");
    return new Response("");
  });
  await fetchAhead(files);
  return fetched;
}

test("Rule: a build ships the files pdf.js needs where the app tells pdf.js to look, with their licenses", async () => {
  const told = await toldPdfjs();
  const [worker, ...fetched] = await fetchedAhead([]);
  const built = await build({
    configFile: false, logLevel: "silent", plugins: [pdfjsFiles()],
    build: { write: false, rollupOptions: { input: new URL("./pdf-header.ts", import.meta.url).pathname } },
  }) as Rolldown.RolldownOutput;
  const shipped = new Set(built.output.map(({ fileName }) => `https://pdf.example/${fileName}`));
  expect([...shipped].filter((file) => /quickjs/i.test(file))).toEqual([]);
  for (const file of [
    `${told.cMapUrl}90ms-RKSJ-H.bcmap`, `${told.cMapUrl}Adobe-Japan1-UCS2.bcmap`, `${told.cMapUrl}LICENSE`,
    `${told.standardFontDataUrl}FoxitDingbats.pfb`, `${told.standardFontDataUrl}LICENSE_FOXIT`,
    `${told.wasmUrl}openjpeg.wasm`, `${told.wasmUrl}jbig2.wasm`, `${told.wasmUrl}qcms_bg.wasm`, `${told.wasmUrl}LICENSE_JBIG2`,
    `${told.iccUrl}CGATS001Compat-v2-micro.icc`, `${told.iccUrl}LICENSE`, ...fetched,
  ]) expect(shipped).toContain(file);
  expect(worker).toBe(GlobalWorkerOptions.workerSrc);
});

test("Rule: the first PDF opens without a connection once the app is open", async () => {
  const told = await toldPdfjs();
  const [worker, ...rest] = await fetchedAhead(["handwriting.woff2"]);
  expect(worker).toBe(GlobalWorkerOptions.workerSrc);
  expect(rest).toEqual(expect.arrayContaining([
    `${told.wasmUrl}openjpeg.wasm`, `${told.wasmUrl}jbig2.wasm`, `${told.wasmUrl}qcms_bg.wasm`, `${told.iccUrl}CGATS001Compat-v2-micro.icc`,
    `${told.standardFontDataUrl}FoxitDingbats.pfb`, `${told.standardFontDataUrl}FoxitSymbol.pfb`, "handwriting.woff2",
  ]));
});

test("Rule: pdf.js's warnings, which can quote the document, stay out of the console", async () => {
  expect(await toldPdfjs()).toMatchObject({ verbosity: VerbosityLevel.ERRORS });
});
