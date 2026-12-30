import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { build } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { pdfjsNotices } from "./document/pdfjs-files.ts";

const temporary = mkdtempSync(join(tmpdir(), "pdf-build-"));
const outDir = join(temporary, "app");
const window = new Window();
const read = (file: string) => readFileSync(file, "utf8");
const page = (file: string) => new window.DOMParser().parseFromString(read(join(outDir, file)), "text/html");
let app: ReturnType<typeof page>;
let licenses: ReturnType<typeof page>;
let files: string[];

beforeAll(async () => {
  await build({
    configFile: "vite.config.ts", configLoader: "runner", logLevel: "silent",
    build: { outDir, minify: false, cssMinify: false },
  });
  app = page("index.html");
  licenses = page("licenses/index.html");
  files = readdirSync(outDir, { recursive: true, encoding: "utf8" });
});

afterAll(() => {
  window.close();
  rmSync(temporary, { recursive: true });
});

test("both pages load relative assets under /app/ or at the root, without inline scripts or styles", () => {
  expect(files).not.toContain("assets/phone-pages.js");
  for (const [document, prefix] of [[app, "./"], [licenses, "../"]] as const) {
    expect(document.querySelector('script[src$="phone-pages.js"]')).toBeNull();
    for (const element of document.querySelectorAll("[src], link[href]")) {
      expect(element.getAttribute("src") ?? element.getAttribute("href")).not.toMatch(/^(\/|http)/i);
    }
    expect(document.querySelector("script:not([src]), style, [style]")).toBeNull();
    expect(document.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe(prefix + "favicon.svg");
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe(prefix + "apple-touch-icon.png");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    expect(document.querySelector('meta[http-equiv="Content-Security-Policy"]')).toBeNull();
    for (const [scheme, color] of [["light", "#ffffff"], ["dark", "#0a0a0a"]]) {
      const theme = document.querySelector(`meta[name="theme-color"][media="(prefers-color-scheme: ${scheme})"]`);
      expect(theme?.getAttribute("content")).toBe(color);
    }
  }
  expect(app.querySelector("noscript")?.textContent).toBe("hubnx PDF needs JavaScript to open a PDF.");
  expect(app.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
    "Open a PDF, fill it in, sign it and save it. Your file never leaves your device.",
  );
});

test("the stylesheets load only relative assets", () => {
  const styles = files.filter(file => file.endsWith(".css"));
  expect(styles.length).toBeGreaterThanOrEqual(2);
  for (const file of styles) {
    expect(read(join(outDir, file))).not.toMatch(/(?:url\(\s*|@import\s+)["']?(?:\/|http)/i);
  }
});

test("the icons and versioned pdf.js resources ship, except QuickJS", () => {
  for (const file of ["favicon.svg", "icon.svg"]) expect(read(join(outDir, file))).toBe(read("public/" + file));
  expect(readFileSync(join(outDir, "apple-touch-icon.png")).equals(readFileSync("src/site/public/apple-touch-icon.png"))).toBe(true);
  const { version } = JSON.parse(read("node_modules/pdfjs-dist/package.json"));
  expect(files.filter(file => /quickjs/i.test(file))).toEqual([]);
  expect(licenses.body.textContent).not.toMatch(/quickjs/i);
  for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
    const shipped = readdirSync(join(outDir, `assets/pdfjs-${version}`, folder));
    const installed = readdirSync(join("node_modules/pdfjs-dist", folder));
    expect(shipped.sort()).toEqual(installed.filter(file => !/quickjs/i.test(file)).sort());
  }
});

test("the four Liberation Sans faces and their license come from the Open Font License release", () => {
  const { version } = JSON.parse(read("node_modules/pdfjs-dist/package.json"));
  const folder = join(outDir, `assets/pdfjs-${version}`, "standard_fonts");
  const names = readdirSync(folder).filter(name => /liberation/i.test(name));
  expect(names).toHaveLength(5);
  for (const name of names) {
    const original = name === "LICENSE_LIBERATION" ? "LICENSE" : name;
    const expected = readFileSync(join("src/document/liberation", original));
    expect(readFileSync(join(folder, name)).equals(expected), name).toBe(true);
  }
  expect(pdfjsNotices()).toContainEqual({
    name: "Liberation Sans 2.1.5", license: "OFL-1.1", source: "https://github.com/liberationfonts/liberation-fonts",
    text: read("src/document/liberation/LICENSE").trim(),
  });
  expect(licenses.body.textContent).not.toContain("Liberation Sans 1.07.4");
});

test("the script-free licenses page links back and opens source links in new tabs", () => {
  expect(licenses.title).toBe("Open-source licenses · hubnx PDF");
  expect(licenses.querySelector("h1")?.textContent).toBe("Open-source licenses");
  expect(licenses.querySelector("script")).toBeNull();
  expect(licenses.querySelector('a[href="../"]')?.textContent).toBe("Back to hubnx PDF");
  expect(licenses.querySelector('a[href="https://github.com/hubnx/pdf"]')?.textContent).toBe("github.com/hubnx/pdf");
  for (const link of licenses.querySelectorAll('a[href^="http"]')) expect(link.getAttribute("target")).toBe("_blank");
});

test("each package, font, decoder, data set and icon credit carries its own full notice", () => {
  const entries = Array.from(licenses.querySelectorAll("details"));
  const notices = {
    "pdfjs-dist": ["LICENSE"],
    "Adobe CMap resources": ["cmaps/LICENSE"],
    "Foxit fonts, from PDFium": ["standard_fonts/LICENSE_FOXIT"],
    "Liberation Sans 2.1.5": ["src/document/liberation/LICENSE"],
    "JBIG2 decoder, from PDFium": ["wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2"],
    OpenJPEG: ["wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG"],
    qcms: ["wasm/LICENSE_QCMS", "wasm/LICENSE_PDFJS_QCMS"],
    "Color profile CGATS001Compat-v2-micro": ["iccs/LICENSE"],
    "Lucide icons": ["licenses/lucide.txt"],
  };
  for (const [name, texts] of Object.entries(notices)) {
    const entry = entries.find(item => item.querySelector("strong")?.textContent === name);
    const folder = name === "Lucide icons" || name === "Liberation Sans 2.1.5" ? "." : "node_modules/pdfjs-dist";
    const expected = texts.map(file => read(join(folder, file)).trim()).join("\n\n");
    expect(entry?.querySelector("pre")?.textContent.trim(), name).toBe(expected);
    expect(entry?.querySelector('a[href^="https://"]'), name).toBeTruthy();
  }
});

test("an unfamiliar pdf.js license stops the build and names the file", () => {
  mkdirSync(join(temporary, "cmaps"));
  writeFileSync(join(temporary, "cmaps/LICENSE_NEW"), "new terms");
  expect(() => pdfjsNotices(temporary)).toThrow("cmaps/LICENSE_NEW");
});
