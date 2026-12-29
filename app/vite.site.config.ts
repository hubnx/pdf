import { relative, resolve } from "node:path";
import { defineConfig, normalizePath, runnerImport, type UserConfig } from "vite";

const root = resolve(import.meta.dirname, "src/site");
const pages = ["index.html", "about/index.html", "privacy/index.html", "terms/index.html", "feedback/index.html", "404.html"];
type PageParts = typeof import("./src/site/page-parts.ts");

export default defineConfig(async (): Promise<UserConfig> => {
  const { module: parts } = await runnerImport<PageParts>(resolve(root, "page-parts.ts"));
  return {
    root,
    publicDir: "public",
    build: {
      outDir: resolve(import.meta.dirname, "dist"),
      emptyOutDir: false,
      rolldownOptions: { input: pages.map(page => resolve(root, page)) },
    },
    plugins: [{
      name: "site-pages",
      transformIndexHtml: {
        order: "pre",
        handler(html, { filename }) {
          const path = "/" + normalizePath(relative(root, filename)).replace(/index\.html$/, "");
          return parts.fillParts({ html, path });
        },
      },
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "robots.txt", source: parts.robotsTxt() });
        this.emitFile({ type: "asset", fileName: "sitemap.xml", source: parts.sitemapXml() });
      },
    }],
  };
});
