import { expect, test } from "vitest";
import { sitePages, type SitePageSpec } from "./pages.ts";
import { escapeHtml, renderAllSitePages, renderSitePageHtml } from "./render.ts";

test("escapeHtml neutralises all five HTML-significant characters", () => {
  expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
  );
});

test("rendered HTML escapes untrusted characters in page fields", () => {
  const untrusted: SitePageSpec = {
    path: "/about/",
    title: `Title <script>"bad"</script>`,
    metaDescription: `Desc & 'quote' "attr"`,
    heading: `Heading <img src=x onerror=alert(1)>`,
    lead: `Lead <b onclick="x">bold</b>`,
    primaryLinks: [{ label: `Go <now>`, href: `/app/?a="1"&b='2'` }],
    sections: [
      {
        heading: `Sec <1>`,
        paragraphs: [`Para & <tag>`],
        items: [`Item "quoted" 'single'`],
      },
    ],
  };

  const html = renderSitePageHtml(untrusted);
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<img ");
  expect(html).not.toContain("<b ");
  expect(html).toContain("&lt;script&gt;&quot;bad&quot;&lt;/script&gt;");
  expect(html).toContain(`content="Desc &amp; &#39;quote&#39; &quot;attr&quot;"`);
  expect(html).toContain(`href="/app/?a=&quot;1&quot;&amp;b=&#39;2&#39;"`);
});

test("rendered HTML includes WCAG landmarks, skip link, moss green tokens and makes zero external asset calls", () => {
  const rendered = renderAllSitePages();
  expect(rendered.size).toBe(sitePages.length);

  for (const [route, html] of rendered) {
    expect(html.startsWith("<!doctype html>\n<html lang=\"en\">")).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain('<a href="#main-content">Skip to content</a>');
    expect(html).toContain('<header data-slot="hubnx-header">');
    expect(html).toContain('<main id="main-content">');
    expect(html).toContain('<footer data-slot="hubnx-footer">');
    expect(html.match(/<h1>/g)).toHaveLength(1);

    for (const footerHref of ["/about/", "/privacy/", "/terms/", "/feedback/", "/e-signature-law/"]) {
      expect(html).toContain(`href="${footerHref}"`);
    }

    expect(html).toContain("#4a7000");
    expect(html).toContain("#a8d94a");
    expect(html).toContain("@media (prefers-color-scheme: dark)");
    expect(html).toContain(":focus-visible");

    expect(html).not.toMatch(/http:\/\//i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/<link\b/i);

    if (route === "/feedback/") {
      expect(html).toContain('data-slot="hubnx-feedback"');
    }
  }
});
