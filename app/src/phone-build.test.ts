import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { build } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";
import app from "../phone.config.ts";

const outDir = mkdtempSync(join(tmpdir(), "pdf-phone-"));
const window = new Window();
const parser = new window.DOMParser();
const read = (file: string) => readFileSync(join(outDir, file), "utf8");
const paths = ["/", "/about/", "/licenses/", "/privacy/", "/terms/"];
const page = (path: string) => parser.parseFromString(read(path + "index.html"), "text/html");

beforeAll(async () => {
  for (const configFile of ["vite.config.ts", "vite.site.config.ts"]) {
    await build({ configFile, configLoader: "runner", mode: "phone", logLevel: "silent", build: { outDir } });
  }
});

afterAll(() => {
  window.close();
  rmSync(outDir, { recursive: true });
});

test("only the app, licenses and three information pages ship", () => {
  const files = readdirSync(outDir, { recursive: true, encoding: "utf8" });
  expect(files.filter(file => /\.html$|robots\.txt|sitemap\.xml/.test(file)).sort())
    .toEqual(paths.map(path => path.slice(1) + "index.html").sort());
  expect(page("/").getElementById("app")).toBeTruthy();
  expect(files.some(file => file.startsWith("assets/phone-shell-"))).toBe(true);
  expect(read("assets/native-notices.txt")).toBe(readFileSync("node_modules/@hubnx/phone/NOTICES.md", "utf8"));
  expect(page("/licenses/").body.textContent).toContain("Apache Cordova");
});

test("the shell opens PDFs without requesting device permissions", () => {
  expect(app.opens).toEqual(["pdf"]);
  expect(app.reasons).toEqual({});
  expect(app.oldest).toEqual({ ios: "18.0", android: 26, webView: 125 });
  expect(app.web).toEqual({ command: "pnpm build:phone", folder: "dist/phone" });
});

test.each(paths)("%s sets the offline policy immediately after the charset", path => {
  const { head } = page(path);
  expect(head.firstElementChild?.hasAttribute("charset")).toBe(true);
  const policy = head.children[1]!;
  expect(policy.getAttribute("http-equiv")).toBe("Content-Security-Policy");
  expect(policy.getAttribute("content")).toBe("default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'none'");
  expect(head.querySelector('link[rel="canonical"], meta[name="robots"]')).toBeNull();
});

test.each(paths)("%s needs only bundled files and names no store or phone system", path => {
  const document = page(path);
  expect(document.querySelector("link[rel=stylesheet]")).toBeTruthy();
  const forbidden = /android|\b(iOS|iPadOS|iPhone|iPad|App Store|Google Play|Play Store)\b|\/feedback\/|https:\/\/pdf\.hubnx\.com/gi;
  expect(document.documentElement.outerHTML.match(forbidden)).toBeNull();
  const origin = "https://local.test";
  for (const element of document.querySelectorAll("[href], [src]")) {
    const address = element.getAttribute("href") ?? element.getAttribute("src")!;
    const url = new URL(address, origin + path);
    if (element.tagName === "A" && url.origin !== origin) {
      expect(["https:", "mailto:"]).toContain(url.protocol);
      continue;
    }
    expect(url.origin).toBe(origin);
    const file = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    expect(statSync(join(outDir, file)).isFile(), address).toBe(true);
    if (url.hash) expect(page(url.pathname).getElementById(url.hash.slice(1))).toBeTruthy();
  }
});

test("information pages return to the app, link to its licenses and offer mail on About", () => {
  for (const path of ["/about/", "/privacy/", "/terms/"]) {
    const document = page(path);
    const links = (where: string) => Array.from(document.querySelectorAll(where + " a"), a => a.getAttribute("href"));
    expect(links("header")).toEqual(["/", "/"]);
    expect(links("footer")).toEqual(["/about/", "/privacy/", "/terms/", "/licenses/"]);
  }
  const about = page("/about/");
  expect(about.querySelector('main a[href="mailto:pdf@hubnx.com"]')?.textContent).toContain("Tell us");
  expect(about.querySelector('a[href="https://github.com/hubnx/pdf"]')).toBeTruthy();
  const privacy = page("/privacy/");
  expect(privacy.querySelector("main")?.textContent).toContain("from the feedback page");
  expect(Array.from(privacy.links, a => a.textContent)).not.toContain("feedback page");
});
