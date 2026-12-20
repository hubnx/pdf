import { productName } from "../product.ts";
import { colourTokens, focusTokens, radiusTokens, spacingTokens, typographyTokens } from "../theme/tokens.ts";
import { sitePages, type SitePageSpec, type SiteRoutePath } from "./pages.ts";

const htmlEscapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => htmlEscapes[character] ?? character);
}

const light = colourTokens.light;
const dark = colourTokens.dark;

// Reuse the app's WCAG-checked colour and type tokens so standalone pages match the app with zero external requests.
const siteStylesheet = `
:root { color-scheme: light dark; --canvas: ${light.canvas}; --surface: ${light.surfaceRaised}; --border: ${light.border}; --text: ${light.textPrimary}; --muted: ${light.textSecondary}; --accent: ${light.accent}; --accent-hover: ${light.accentHover}; --on-accent: ${light.textOnAccent}; --focus: ${light.focusRing}; }
@media (prefers-color-scheme: dark) {
  :root { --canvas: ${dark.canvas}; --surface: ${dark.surfaceRaised}; --border: ${dark.border}; --text: ${dark.textPrimary}; --muted: ${dark.textSecondary}; --accent: ${dark.accent}; --accent-hover: ${dark.accentHover}; --on-accent: ${dark.textOnAccent}; --focus: ${dark.focusRing}; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--canvas); color: var(--text); font: ${typographyTokens.fontWeightRegular} ${typographyTokens.fontSizeMd}/${typographyTokens.lineHeightNormal} ${typographyTokens.fontFamilySans}; }
body > a[href="#main-content"] { position: absolute; left: -9999px; top: ${spacingTokens.spacingSm}; padding: ${spacingTokens.spacingSm} ${spacingTokens.spacingMd}; background: var(--accent); color: var(--on-accent); border-radius: ${radiusTokens.radiusSm}; font-weight: ${typographyTokens.fontWeightSemibold}; text-decoration: none; }
body > a[href="#main-content"]:focus { left: ${spacingTokens.spacingMd}; z-index: 10; }
:focus-visible { outline: ${focusTokens.focusRingWidth} solid var(--focus); outline-offset: ${focusTokens.focusRingOffset}; }
header, main, footer { max-width: 48rem; margin: 0 auto; padding: ${spacingTokens.spacingLg} ${spacingTokens.spacingMd}; }
header, footer { display: flex; flex-wrap: wrap; gap: ${spacingTokens.spacingSm} ${spacingTokens.spacingLg}; align-items: center; justify-content: space-between; }
header { border-bottom: 1px solid var(--border); }
footer { border-top: 1px solid var(--border); color: var(--muted); font-size: ${typographyTokens.fontSizeSm}; }
nav { display: flex; flex-wrap: wrap; gap: ${spacingTokens.spacingMd}; }
a { color: var(--accent); text-underline-offset: 0.2em; }
a:hover { color: var(--accent-hover); }
.brand { font-weight: ${typographyTokens.fontWeightBold}; text-decoration: none; color: var(--text); }
h1 { margin: 0 0 ${spacingTokens.spacingSm}; font-size: ${typographyTokens.fontSize2xl}; line-height: ${typographyTokens.lineHeightTight}; }
h2 { margin: 0 0 ${spacingTokens.spacingSm}; font-size: ${typographyTokens.fontSizeXl}; line-height: ${typographyTokens.lineHeightTight}; }
.lead { margin: 0 0 ${spacingTokens.spacingLg}; color: var(--muted); font-size: ${typographyTokens.fontSizeLg}; }
.actions { display: flex; flex-wrap: wrap; gap: ${spacingTokens.spacingSm}; margin: 0 0 ${spacingTokens.spacingXl}; }
.actions a { display: inline-flex; align-items: center; min-height: 2.75rem; padding: ${spacingTokens.spacingSm} ${spacingTokens.spacingLg}; border-radius: ${radiusTokens.radiusMd}; border: 1px solid var(--accent); font-weight: ${typographyTokens.fontWeightSemibold}; text-decoration: none; }
.actions a:first-child { background: var(--accent); color: var(--on-accent); }
.actions a:first-child:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
section { background: var(--surface); border: 1px solid var(--border); border-radius: ${radiusTokens.radiusMd}; padding: ${spacingTokens.spacingLg}; margin-bottom: ${spacingTokens.spacingMd}; }
section p:last-child, section ul:last-child { margin-bottom: 0; }
ul { padding-left: 1.25rem; }
li + li { margin-top: ${spacingTokens.spacingXs}; }
`.trim();

const footerLinks: readonly { label: string; href: SiteRoutePath }[] = [
  { label: "About", href: "/about/" },
  { label: "Privacy", href: "/privacy/" },
  { label: "Terms", href: "/terms/" },
  { label: "Feedback", href: "/feedback/" },
  { label: "E-signature law", href: "/e-signature-law/" },
];

export function renderSitePageHtml(page: SitePageSpec): string {
  const actions = page.primaryLinks?.length
    ? `\n    <div class="actions">${page.primaryLinks.map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join("")}</div>`
    : "";

  const sections = page.sections
    .map((section) => {
      const paragraphs = section.paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join("");
      const items = section.items?.length
        ? `<ul>${section.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      return `    <section><h2>${escapeHtml(section.heading)}</h2>${paragraphs}${items}</section>`;
    })
    .join("\n");

  const feedbackSlot =
    page.path === "/feedback/"
      ? `\n    <section data-slot="hubnx-feedback" aria-label="Feedback form"><p>The feedback form mounts here when wrapped with hubnx web parts.</p></section>`
      : "";

  const footerNav = footerLinks.map((link) => `<a href="${link.href}">${escapeHtml(link.label)}</a>`).join("");

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtml(page.title)}</title>`,
    `  <meta name="description" content="${escapeHtml(page.metaDescription)}">`,
    `  <style>${siteStylesheet}</style>`,
    "</head>",
    "<body>",
    '  <a href="#main-content">Skip to content</a>',
    `  <header data-slot="hubnx-header"><a class="brand" href="/">${escapeHtml(productName)}</a><nav aria-label="Primary"><a href="/app/">Open a PDF</a><a href="/download/">Download</a><a href="/about/">About</a></nav></header>`,
    '  <main id="main-content">',
    `    <h1>${escapeHtml(page.heading)}</h1>`,
    `    <p class="lead">${escapeHtml(page.lead)}</p>${actions}`,
    sections + feedbackSlot,
    "  </main>",
    `  <footer data-slot="hubnx-footer"><nav aria-label="Footer">${footerNav}</nav><span>${escapeHtml(productName)} · AGPL-3.0</span></footer>`,
    "</body>",
    "</html>",
  ].join("\n");
}

export function renderAllSitePages(): ReadonlyMap<SiteRoutePath, string> {
  return new Map(sitePages.map((page) => [page.path, renderSitePageHtml(page)]));
}
