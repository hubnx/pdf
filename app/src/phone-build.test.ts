import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Window } from "happy-dom";
import { build, runnerImport } from "vite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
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
  expect(files).not.toContain("assets/native-notices.txt");
  expect(page("/licenses/").body.textContent).toContain("Apache Cordova");
});

test("the shell can remove the Android package and native rows on iPhone", async () => {
  type ShellPages = typeof import("../node_modules/@hubnx/phone/make/pages.ts");
  const { module: shell } = await runnerImport<ShellPages>(resolve("node_modules/@hubnx/phone/make/pages.ts"));
  const html = read("licenses/index.html");
  const rows = readFileSync("node_modules/@hubnx/phone/NOTICES.md", "utf8").split("\n")
    .filter(row => row.endsWith("| Android apps |"));
  expect(rows.length).toBeGreaterThan(0);
  expect(html).toContain("<li><details><summary><strong>@capacitor/android</strong>");
  const text = page("/licenses/").body.textContent;
  for (const row of rows) expect(text).toContain(row);
  const apple = shell.dressed("licenses/index.html", html, "ios");
  expect(apple).not.toMatch(/android/i);
  expect(apple).toContain("Apache Cordova");
  expect(apple).toContain("<strong>@capacitor/ios</strong>");
});

test("the licenses stylesheet leaves room for all four edges of the phone", () => {
  const sheet = read(page("/licenses/").querySelector("link[rel=stylesheet]")!.getAttribute("href")!);
  for (const side of ["top", "right", "bottom", "left"]) {
    expect(sheet).toContain(`--hubnx-inset-${side}:var(--edge-${side}`);
    expect(sheet).toContain(`var(--hubnx-inset-${side})`);
  }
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
  const forbidden = /\b(iOS|iPadOS|iPhone|iPad|App Store|Google Play|Play Store)\b|\/feedback\/|https:\/\/pdf\.hubnx\.com/gi;
  const html = document.documentElement.outerHTML;
  const words = path === "/licenses/" ? html.replace("<strong>@capacitor/ios</strong>", "") : html;
  expect(words.match(forbidden)).toBeNull();
  if (path !== "/licenses/") expect(html.match(/android/i)).toBeNull();
  const origin = "https://local.test";
  for (const element of document.querySelectorAll("[href], [src]")) {
    const address = element.getAttribute("href") ?? element.getAttribute("src")!;
    const url = new URL(address, origin + path);
    if (element.tagName === "A" && url.origin !== origin) {
      expect(["https:", "mailto:"]).toContain(url.protocol);
      continue;
    }
    expect(url.origin).toBe(origin);
    if (path === "/" || path === "/licenses/") expect(address).toMatch(/^\/(?!\/)/);
    const file = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    expect(statSync(join(outDir, file)).isFile(), address).toBe(true);
    if (url.hash) expect(page(url.pathname).getElementById(url.hash.slice(1))).toBeTruthy();
  }
});

function openPage(path: string, origin = "https://pdf.hubnx.com") {
  const phone = new Window({ url: origin + path });
  const built = page(path === "/app/" ? "/" : path);
  const { document, location } = phone;
  document.documentElement.dataset.phone = origin.startsWith("https") ? "android" : "ios";
  document.body.innerHTML = built.body.innerHTML;
  const script = built.querySelector((path === "/app/" ? "body" : "head") + ' script[src="/assets/phone-pages.js"]');
  expect(script).toBeTruthy();
  // This DOM treats replace as assign, even for a fragment. Check both the call and cancellation.
  const replace = vi.spyOn(location, "replace").mockImplementation(() => {});
  new Function("document", "location", read(script!.getAttribute("src")!))(document, location);
  return { phone, document, replace };
}

test.each(["https://pdf.hubnx.com", "capacitor://localhost"])("%s replaces pages and fragments and leaves mail and other sites alone", origin => {
  const { phone, document, replace } = openPage("/privacy/", origin);
  const press = (selector: string) => document.querySelector(selector)!
    .dispatchEvent(new phone.Event("click", { bubbles: true, cancelable: true }));
  for (const selector of ["header img", 'a[href="/terms/"]', ".skip", 'a[href="#delete-a-report"]']) {
    const link = document.querySelector(selector)!.closest("a")!;
    expect(press(selector)).toBe(false);
    expect(replace).toHaveBeenCalledExactlyOnceWith(new URL(link.getAttribute("href")!, phone.location.href).href);
    replace.mockClear();
  }
  expect(press('a[href^="https:"]')).toBe(true);
  expect(press('a[href^="mailto:"]')).toBe(true);
  expect(replace).not.toHaveBeenCalled();
  phone.close();
});

test.each(paths.slice(1))("%s returns to the reader on Back and when visible, never when hidden", path => {
  const { phone, document, replace } = openPage(path);
  expect(document.dispatchEvent(new phone.Event("phone-back", { cancelable: true }))).toBe(false);
  expect(replace).toHaveBeenCalledExactlyOnceWith("/");
  replace.mockClear();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden" as typeof document.visibilityState);
  document.dispatchEvent(new phone.Event("visibilitychange"));
  expect(replace).not.toHaveBeenCalled();
  visibility.mockRestore();
  document.dispatchEvent(new phone.Event("visibilitychange"));
  expect(replace).toHaveBeenCalledExactlyOnceWith("/");
  phone.close();
});

test("the reader at /app/ replaces links but keeps its own Back and foreground handling", () => {
  const { phone, document, replace } = openPage("/app/");
  const link = document.createElement("a");
  link.href = "/licenses/";
  document.body.append(link);
  link.click();
  expect(replace).toHaveBeenCalledExactlyOnceWith(link.href);
  link.addEventListener("click", event => event.preventDefault());
  link.click();
  expect(document.dispatchEvent(new phone.Event("phone-back", { cancelable: true }))).toBe(true);
  document.dispatchEvent(new phone.Event("visibilitychange"));
  expect(replace).toHaveBeenCalledOnce();
  phone.close();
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
