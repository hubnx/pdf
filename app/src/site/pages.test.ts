import { expect, test } from "vitest";
import { SUITE_LINE, sitePages, type SitePageSpec, type SiteRoutePath } from "./pages.ts";

function getPage(path: SiteRoutePath): SitePageSpec {
  const page = sitePages.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`Missing page spec for ${path}`);
  return page;
}

function pageText(page: SitePageSpec): string {
  const parts = [
    page.title,
    page.metaDescription,
    page.heading,
    page.lead,
    ...(page.primaryLinks ?? []).flatMap((link) => [link.label, link.href]),
    ...page.sections.flatMap((section) => [section.heading, ...section.paragraphs, ...(section.items ?? [])]),
  ];
  return parts.join("\n");
}

test("all seven R1 site routes are defined with unique paths and titles", () => {
  const expectedRoutes: SiteRoutePath[] = [
    "/",
    "/download/",
    "/about/",
    "/feedback/",
    "/privacy/",
    "/terms/",
    "/e-signature-law/",
  ];
  const paths = sitePages.map((page) => page.path);
  const titles = sitePages.map((page) => page.title);

  expect(paths).toHaveLength(expectedRoutes.length);
  expect(new Set(paths)).toEqual(new Set(expectedRoutes));
  expect(new Set(titles).size).toBe(sitePages.length);
});

test("home page names Acrobat and DocuSign, says open source, links /app/ and /download/, and NEVER contains the suite line", () => {
  const home = getPage("/");
  const text = pageText(home);

  expect(text).toContain("Acrobat");
  expect(text).toContain("DocuSign");
  expect(text).toMatch(/open[- ]source/i);
  expect(text).toContain("AGPL-3.0");
  expect(text).toMatch(/nothing uploaded/i);
  expect(home.primaryLinks?.map((link) => link.href)).toEqual(["/app/", "/download/"]);
  expect(text).not.toContain(SUITE_LINE);
});

test("/about/ carries the suite line and AGPL-3.0 plus third-party licence acknowledgements", () => {
  const text = pageText(getPage("/about/"));

  expect(text).toContain(SUITE_LINE);
  expect(text).toContain("AGPL-3.0");
  expect(text).toContain("pdf.js");
  expect(text).toContain("Apache-2.0");
  expect(text).toContain("pyHanko");
  expect(text).toContain("python-pkcs11");
  expect(text).toContain("MIT");
  expect(text).toContain("python-build-standalone");
  expect(text).toContain("MPL-2.0");
});

test("/e-signature-law/ names ESIGN exceptions and eIDAS levels and NEVER says 'legally binding everywhere'", () => {
  const text = pageText(getPage("/e-signature-law/"));

  expect(text).toContain("ESIGN");
  expect(text).toMatch(/wills/i);
  expect(text).toMatch(/family law/i);
  expect(text).toMatch(/court papers/i);
  expect(text).toContain("eIDAS");
  expect(text).toContain("SES");
  expect(text).toContain("AdES");
  expect(text).toContain("QES");

  for (const page of sitePages) {
    expect(pageText(page)).not.toMatch(/legally binding everywhere/i);
  }
});

test("/download/ lists Mac, Windows, Linux, stores, Homebrew and browser /app/", () => {
  const text = pageText(getPage("/download/"));

  expect(text).toContain("Mac");
  expect(text).toContain("Windows");
  expect(text).toContain("Linux");
  expect(text).toMatch(/stores/i);
  expect(text).toContain("Homebrew");
  expect(text).toContain("/app/");
});

test("/privacy/, /terms/ and /feedback/ state local-first privacy, AGPL-3.0 no warranty and private PDF guidance", () => {
  const privacy = pageText(getPage("/privacy/"));
  expect(privacy).toMatch(/no account/i);
  expect(privacy).toMatch(/no document uploads/i);
  expect(privacy).toMatch(/no tracking/i);
  expect(privacy).toMatch(/timestamp servers/i);
  expect(privacy).toMatch(/revocation checks/i);
  expect(privacy).toMatch(/trust lists/i);
  expect(privacy).toMatch(/updates/i);

  const terms = pageText(getPage("/terms/"));
  expect(terms).toContain("AGPL-3.0");
  expect(terms).toMatch(/no warranty|without warranty/i);

  const feedback = pageText(getPage("/feedback/"));
  expect(feedback).toMatch(/private/i);
  expect(feedback).toMatch(/PDF/i);
});
