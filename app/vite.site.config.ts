import { relative, resolve } from "node:path";
import { defineConfig, normalizePath, runnerImport, type Plugin, type UserConfig } from "vite";

const root = resolve(import.meta.dirname, "src/site");
const bundled = ["about/index.html", "privacy/index.html", "terms/index.html"];
type PageParts = typeof import("./src/site/page-parts.ts");

// In the app there is no server to send the policy with the page.
export const phonePolicy: Plugin = {
  name: "phone-policy",
  apply: (_, { mode }) => mode === "phone",
  transformIndexHtml(html) {
    const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'none'";
    return html.replace(/<meta charset=[^>]+>/, `$&\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`)
      .replace('<meta name="robots" content="noindex">', "");
  },
};

export default defineConfig(async ({ mode }): Promise<UserConfig> => {
  const phone = mode === "phone";
  const pages = phone ? bundled : ["index.html", ...bundled, "feedback/index.html", "404.html"];
  const { module: parts } = await runnerImport<PageParts>(resolve(root, "page-parts.ts"));
  return {
    root,
    publicDir: "public",
    build: {
      outDir: resolve(import.meta.dirname, phone ? "dist/phone" : "dist"),
      emptyOutDir: false,
      rolldownOptions: { input: pages.map(page => resolve(root, page)) },
    },
    plugins: [phonePolicy, {
      name: "site-pages",
      transformIndexHtml: {
        order: "pre",
        handler(html, { filename }) {
          const path = "/" + normalizePath(relative(root, filename)).replace(/index\.html$/, "");
          return parts.fillParts({ html, path, phone });
        },
      },
      generateBundle() {
        if (phone) return;
        this.emitFile({ type: "asset", fileName: "robots.txt", source: parts.robotsTxt() });
        this.emitFile({ type: "asset", fileName: "sitemap.xml", source: parts.sitemapXml() });
      },
    }],
  };
});
