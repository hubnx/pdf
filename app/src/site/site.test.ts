// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"handleDisabledFileLoadingAsSuccess":true}}
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { fillParts, isReleased, SITE_URL } from "./page-parts.ts";

const paths = ["/", "/about/", "/privacy/", "/terms/", "/feedback/", "/404.html"];
const outDir = mkdtempSync(join(tmpdir(), "pdf-site-"));
const read = (file: string) => readFileSync(join(outDir, file), "utf8");
const pages = new Map<string, Document>();
const parser = new DOMParser();

function buildSite(outDir: string) {
  const configFile = resolve(import.meta.dirname, "../../vite.site.config.ts");
  return build({ configFile, configLoader: "runner", build: { outDir }, logLevel: "silent" });
}

beforeAll(async () => {
  writeFileSync(join(outDir, "existing.txt"), "keep");
  await buildSite(outDir);
  for (const path of paths) {
    const file = path.endsWith("/") ? path + "index.html" : path;
    pages.set(path, parser.parseFromString(read(file), "text/html"));
  }
});

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

test("the six pages and public files build without clearing the output or creating the app", () => {
  expect(pages.size).toBe(6);
  for (const file of ["robots.txt", "sitemap.xml", "favicon.svg", "icon.svg"]) expect(read(file)).toBeTruthy();
  expect(read("existing.txt")).toBe("keep");
  expect(existsSync(join(outDir, "app"))).toBe(false);
});

test("building the site preserves an existing app", async () => {
  const output = join(outDir, "with-app");
  mkdirSync(join(output, "app"), { recursive: true });
  const appPage = join(output, "app/index.html");
  writeFileSync(appPage, "existing app");
  await buildSite(output);
  expect(readFileSync(appPage, "utf8")).toBe("existing app");
});

test("pages load only built local files and require no inline styles, scripts or event handlers", () => {
  expect(existsSync(join(outDir, "assets/phone-pages.js"))).toBe(false);
  for (const page of pages.values()) {
    expect(page.querySelector('script[src$="phone-pages.js"]')).toBeNull();
    expect(page.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/apple-touch-icon.png");
    expect(page.querySelector('meta[http-equiv="Content-Security-Policy"]')).toBeNull();
    expect(page.querySelector("style, [style], script:not([src])")).toBeNull();
    expect(page.documentElement.outerHTML).not.toMatch(/\son\w+\s*=/i);
    expect(page.querySelector('link[rel="stylesheet"]')).toBeTruthy();
    expect(page.querySelector('script[type="module"][src]')).toBeTruthy();
    for (const script of page.scripts) expect(script.textContent.trim()).toBe("");
    for (const element of page.querySelectorAll('[src], link[rel="stylesheet"], link[rel="modulepreload"], link[rel="icon"], link[rel="apple-touch-icon"]')) {
      const address = element.getAttribute("src") ?? element.getAttribute("href")!;
      expect(address).toMatch(/^\/(?!\/)/);
      expect(new URL(address, SITE_URL).origin).toBe(SITE_URL);
      expect(read(address)).toBeTruthy();
    }
  }
});

test("only the feedback page loads the form script", () => {
  for (const [path, page] of pages) {
    const scripts = Array.from(page.scripts, script => read(script.getAttribute("src")!));
    expect(scripts.some(code => code.includes("data-feedback"))).toBe(path === "/feedback/");
  }
});

test("each page has its own title, one main heading, a working skip link and common navigation", () => {
  const titles = new Set<string>();
  for (const page of pages.values()) {
    expect(page.documentElement.lang).toBe("en");
    expect(page.title).toBeTruthy();
    titles.add(page.title);
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    expect(page.querySelectorAll("main")).toHaveLength(1);
    expect(page.querySelector("main")?.id).toBe("main-content");
    expect(page.querySelector('a[href="#main-content"]')).toBeTruthy();
    const links = (selector: string) => Array.from(page.querySelectorAll(selector), a => [a.textContent, a.getAttribute("href")]);
    expect(links("header a")).toEqual([["hubnx PDF", "/"], ["Open a PDF", "/app/"]]);
    expect(links("footer a")).toEqual([
      ["About", "/about/"], ["Feedback", "/feedback/"], ["Privacy", "/privacy/"],
      ["Terms", "/terms/"], ["Source code (opens in a new tab)", "https://github.com/hubnx/pdf"], ["Open-source licenses", "/app/licenses/"],
    ]);
  }
  expect(titles.size).toBe(pages.size);
});

test("each real page describes itself and has its own canonical address", () => {
  expect(SITE_URL).toBe("https://pdf.hubnx.com");
  for (const [path, page] of pages) {
    const canonical = page.querySelector('link[rel="canonical"]');
    if (path === "/404.html") expect(canonical).toBeNull();
    else {
      expect(canonical?.getAttribute("href")).toBe(SITE_URL + path);
      expect(page.querySelector('meta[name="description"]')?.getAttribute("content")).toBeTruthy();
    }
  }
});

test("a link to a real page shows the page's own title and description with our picture, and the phone app's pages carry none of it", () => {
  const picture = readFileSync(join(outDir, "share.png"));
  // A PNG says its width and height right after its first words.
  const size = [picture.readUInt32BE(16), picture.readUInt32BE(20)].map(String);
  for (const [path, page] of pages) {
    const said = (name: string) => page.querySelector(`meta[property="og:${name}"]`)?.getAttribute("content");
    expect(fillParts({ html: "<!--head-->", path, phone: true })).not.toMatch(/og:|twitter:/);
    if (path === "/404.html") {
      expect(page.head.innerHTML).not.toMatch(/og:|twitter:/);
      continue;
    }
    expect([said("type"), said("site_name")]).toEqual(["website", "hubnx PDF"]);
    expect(page.querySelector('meta[name="twitter:card"]')?.getAttribute("content")).toBe("summary_large_image");
    expect([said("title"), said("description"), said("url")]).toEqual([
      page.title, page.querySelector('meta[name="description"]')!.getAttribute("content"), SITE_URL + path,
    ]);
    expect([said("image"), said("image:width"), said("image:height")]).toEqual([`${SITE_URL}/share.png`, ...size]);
    expect(said("image:alt")).toBeTruthy();
  }
});

test("all pages opt out of indexing before release and only the missing page does afterwards", () => {
  const noindex = 'meta[name="robots"][content="noindex"]';
  for (const [path, page] of pages) {
    expect(!!page.querySelector(noindex)).toBe(!isReleased || path === "/404.html");
    for (const released of [false, true]) {
      const html = fillParts({ html: "<!--head-->", path, released });
      expect(!!parser.parseFromString(html, "text/html").querySelector(noindex)).toBe(!released || path === "/404.html");
    }
  }
});

test("robots points to a sitemap listing the home and about pages only", () => {
  expect(read("robots.txt").trim()).toBe(`User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml`);
  const sitemap = parser.parseFromString(read("sitemap.xml"), "application/xml");
  expect(Array.from(sitemap.querySelectorAll("urlset url loc"), loc => loc.textContent)).toEqual([SITE_URL + "/", SITE_URL + "/about/"]);
});

test("site links resolve to known pages and outbound links open in a new tab", () => {
  for (const [path, page] of pages) {
    for (const link of page.querySelectorAll("a")) {
      const url = new URL(link.getAttribute("href")!, SITE_URL + path);
      if (url.origin === SITE_URL) expect([...paths, "/app/", "/app/licenses/"]).toContain(url.pathname);
      else expect(link.target).toBe("_blank");
    }
  }
});

function pdfWords(page: Document): string {
  const copy = page.cloneNode(true) as Document;
  copy.querySelector(".more-from-hub-nexus")?.remove();
  const description = copy.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  return copy.documentElement.textContent + " " + description;
}

test("the home page offers Save and sharing where supported", () => {
  expect(pages.get("/")!.querySelector("main li:last-child")?.textContent)
    .toContain("Save the filled PDF, or share it where your browser can.");
});

test("the pages never say download for the filled PDF", () => {
  for (const page of pages.values()) {
    expect(pdfWords(page)).not.toMatch(/\bdownload(?:s|ed|ing)?\b/i);
  }
});

test("About covers use on your own device", () => {
  expect(pages.get("/about/")!.querySelector("main p")?.textContent).toContain("It works on your own device");
});

test.each(["/privacy/", "/terms/"])("%s shows the January release date", path => {
  expect(pages.get(path)!.querySelector("main .muted")?.textContent).toBe("Updated January 1, 2027.");
});

test("privacy explains handwriting requests, feedback retention and the offline phone and tablet app", () => {
  const privacy = pages.get("/privacy/")!.querySelector("main")!;
  expect(privacy.textContent).toContain("someone typed a name in Arabic letters, for example, but never the name");
  expect(privacy.textContent).toContain("its servers’ logs keep it for 30 days");
  expect(privacy.textContent).toContain("a private list on GitHub");
  expect(privacy.querySelector('a[href="https://www.hubnx.com/about/privacy"]')?.textContent).toContain("Hub Nexus’s privacy policy");
  expect(privacy.textContent).toContain("The app for phones and tablets");
  expect(privacy.textContent).toContain("It asks no server for anything, ours included.");
});

test("feedback links directly to the steps to delete a report and explains what remains", () => {
  const privacy = pages.get("/privacy/")!;
  const link = privacy.querySelector('a[href="#delete-a-report"]')!;
  expect(link?.textContent).toBe("delete one");
  const heading = privacy.getElementById("delete-a-report")!;
  expect(link.closest("p")?.nextElementSibling).toBe(heading);
  expect(heading.textContent).toBe("Delete a report");
  const steps = privacy.querySelector("#delete-a-report + p + ol")!;
  expect(steps.children).toHaveLength(2);
  expect(steps.querySelector('a[href="mailto:pdf@hubnx.com"]')?.textContent).toBe("pdf@hubnx.com");
  expect(steps.nextElementSibling?.textContent).toContain("the report and the copy are deleted after 90 days");
  expect(steps.nextElementSibling?.textContent).toContain("kept for 30 days either way");
});

test("only other Hub Nexus products name phone systems or stores or promise desktop apps", () => {
  for (const [path, page] of pages) {
    const cards = page.querySelector(".more-from-hub-nexus");
    expect(!!cards).toBe(path === "/" || path === "/about/");
    const words = pdfWords(page);
    expect(words).not.toMatch(/\b(ios|ipados|android|app\s*store|google\s+play|(play|microsoft|galaxy)\s+store)\b/i);
    expect(words).not.toMatch(/\b(homebrew|desktop|mac(os)?|windows|linux)\b/i);
  }
});

test("an unknown marker stops the build", () => {
  expect(() => fillParts({ path: "/", html: "<!--unknown-->" })).toThrow(/unknown/i);
});

vi.mock(import("@hubnx/web-parts/feedback-form"), { spy: true });

async function openFeedbackPage() {
  vi.resetModules();
  document.body.innerHTML = pages.get("/feedback/")!.querySelector("main")!.innerHTML;
  await import("./feedback-page.ts");
}

test("feedback shows the form until sent, then moves focus to Thank you", async () => {
  await openFeedbackPage();
  const { FeedbackForm } = await import("@hubnx/web-parts/feedback-form");
  const holder = document.querySelector<HTMLElement>('[data-feedback="form"]')!;
  const done = document.querySelector<HTMLElement>('[data-feedback="done"]')!;
  expect(holder.querySelector("form")).toBeTruthy();
  expect(holder.hidden).toBe(false);
  expect(done.hidden).toBe(true);
  const [root, options] = vi.mocked(FeedbackForm).mock.lastCall!;
  expect(root).toBe(holder);
  expect(options.app).toEqual({ key: "pdf", name: "hubnx PDF", support: "pdf@hubnx.com" });
  expect(options.about()).toBe("hubnx PDF");
  expect(await options.picture()).toBeUndefined();
  options.sent();
  expect(holder.hidden).toBe(true);
  expect(done.hidden).toBe(false);
  expect(document.activeElement).toBe(done.querySelector("h2"));
  expect(document.activeElement?.textContent).toBe("Thank you");
});

test("feedback locks the draft while sending and allows corrections after a refusal", async ({ onTestFinished }) => {
  await openFeedbackPage();
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { respond = resolve; });
  const post = vi.spyOn(globalThis, "fetch").mockReturnValue(pending);
  onTestFinished(() => { post.mockRestore(); });
  const form = document.querySelector("form")!;
  const message = form.querySelector("textarea")!;
  const email = form.querySelector("input")!;
  const controls = [message, email, ...form.querySelectorAll("button")];
  message.value = "The page is blank.";
  email.value = "reader@example.com";
  form.requestSubmit();
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce(), { timeout: 10_000 });
  for (const control of controls) expect(control.disabled).toBe(true);

  respond(new Response(null, { status: 400 }));
  await vi.waitFor(() => expect(document.activeElement).toBe(email), { timeout: 10_000 });
  for (const control of controls) expect(control.disabled).toBe(false);
  expect(message.value).toBe("The page is blank.");
  expect(email.value).toBe("reader@example.com");
});
