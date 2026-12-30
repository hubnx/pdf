import { openOutboundLinksInNewTab } from "@hubnx/web-parts/external-links";
import { moreFromHubNexus } from "@hubnx/web-parts/more-from-hub-nexus";
import { productName } from "../product.ts";

export const SITE_URL = "https://pdf.hubnx.com";
export const isReleased = false; // Turn true on release day so search engines can show the site.

const header = `<a class="skip button button-primary" href="#main-content">Skip to content</a>
  <header>
    <a class="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28">${productName}</a>
    <a href="/app/">Open a PDF</a>
  </header>`;

const footer = ({ phone }: { phone: boolean }) => `<footer>
    <a href="/about/">About</a>
    ${phone ? "" : '<a href="/feedback/">Feedback</a>'}
    <a href="/privacy/">Privacy</a>
    <a href="/terms/">Terms</a>
    ${phone ? "" : '<a href="https://github.com/hubnx/pdf">Source code</a>'}
    <a href="/app/licenses/">Open-source licenses</a>
  </footer>`;

/** What a link to a page shows in a message or a post: the page's own title and description, and one picture for all of them. */
function shareTags({ html, path }: { html: string; path: string }): string[] {
  const [, title = ""] = html.match(/<title>(.*?)<\/title>/) ?? [];
  const [, description = ""] = html.match(/<meta name="description" content="(.*?)">/) ?? [];
  const tags = {
    type: "website",
    site_name: productName,
    title: title.replaceAll('"', "&quot;"),
    description,
    url: SITE_URL + path,
    image: `${SITE_URL}/share.png`,
    "image:width": "1280",
    "image:height": "640",
    "image:alt": "Fill in and sign PDFs without uploading them. Free, in your browser. A school's permission form, filled in and signed.",
  };
  return [
    ...Object.entries(tags).map(([name, content]) => `<meta property="og:${name}" content="${content}">`),
    '<meta name="twitter:card" content="summary_large_image">',
  ];
}

function head({ html, path, released, phone }: { html: string; path: string; released: boolean; phone: boolean }): string {
  const missing = path === "/404.html";
  return [
    phone || missing ? "" : `<link rel="canonical" href="${SITE_URL}${path}">`,
    !phone && (missing || !released) ? '<meta name="robots" content="noindex">' : "",
    ...(phone || missing ? [] : shareTags({ html, path })),
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">',
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a0a0a">',
    '<link rel="stylesheet" href="/site.css">',
    phone ? '<script vite-ignore src="/assets/phone-pages.js"></script>' : "",
    '<script type="module" src="/page.ts"></script>',
  ].filter(Boolean).join("\n  ");
}

export function fillParts({ html, path, released = isReleased, phone = false }: {
  html: string; path: string; released?: boolean; phone?: boolean;
}): string {
  if (phone) {
    html = path === "/privacy/"
      ? html.replace('<a href="/feedback/">feedback page</a>', "feedback page")
      : html.replace('href="/feedback/"', 'href="mailto:pdf@hubnx.com"');
  }
  const page = html.replace(/<!--(.*?)-->/gs, (_, marker: string) => {
    switch (marker) {
      case "head": return head({ html, path, released, phone });
      case "header": return header;
      case "footer": return footer({ phone });
      case "more-from-hub-nexus": return moreFromHubNexus({ self: "pdf" });
      default: throw new Error(`Unknown site marker "${marker}" in ${path}`);
    }
  });
  return openOutboundLinksInNewTab(phone ? page.replaceAll('href="/app/', 'href="/') : page, SITE_URL);
}

export function robotsTxt(): string {
  return `User-agent: *
Allow: /
Sitemap: ${SITE_URL}/sitemap.xml
`;
}

export function sitemapXml(): string {
  const urls = ["/", "/about/"].map(path => `  <url><loc>${SITE_URL}${path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}
