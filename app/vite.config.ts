import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig, runnerImport } from "vite";
import { pdfjsFiles, pdfjsNotices } from "./src/document/pdfjs-files.ts";
import { handwritingFonts } from "./src/signature/type.ts";
import { phonePolicy } from "./vite.site.config.ts";

// Node won't strip types from TypeScript installed under node_modules.
const { resolve } = createRequire(import.meta.url);
const { module: notices } = await runnerImport<typeof import("@hubnx/web-parts/licenses")>(
  resolve("@hubnx/web-parts/licenses"),
);
const licenses = notices.licensesPage({
  siteUrl: "https://pdf.hubnx.com",
  decisions: Object.fromEntries(handwritingFonts.map(({ id }) => {
    const name = `@fontsource/${id}`;
    const { license } = JSON.parse(readFileSync(resolve(`${name}/package.json`), "utf8"));
    if (license !== "OFL-1.1") throw new Error(`Unexpected handwriting font license for ${name}: ${license}`);
    return [name, "OFL-1.1 permits bundling the unchanged font with the app. Its copyright and license ship on the licenses page."];
  })),
  extras: [
    ...pdfjsNotices(),
    {
      name: "Lucide icons", license: "ISC AND MIT", source: "https://github.com/lucide-icons/lucide",
      text: readFileSync(resolve("./licenses/lucide.txt"), "utf8"),
    },
  ],
});

export default defineConfig({
  base: "./",
  build: {
    outDir: "dist/app",
    emptyOutDir: true,
    rolldownOptions: { input: ["index.html", "licenses/index.html"] },
  },
  plugins: [pdfjsFiles(), licenses, phonePolicy, {
    name: "phone-credits",
    apply: (_, { mode }) => mode === "phone",
    transformIndexHtml: {
      order: "post",
      // Name the native parts by language so both stores get the same credits.
      handler: html => html.replace("@capacitor/android", "Capacitor (Java)")
        .replace("@capacitor/ios", "Capacitor (Swift)")
        .replace("| AndroidX | The Android Open Source Project |", "| Jetpack libraries | AOSP |")
        .replaceAll("| Android apps |", "| Java builds |"),
    },
    // Keep the original table of native credits alongside the page with the common labels.
    generateBundle() {
      const notices = new URL("./NOTICES.md", import.meta.resolve("@hubnx/phone"));
      this.emitFile({ type: "asset", fileName: "assets/native-notices.txt", source: readFileSync(notices) });
    },
  }],
  worker: { plugins: () => [licenses] },
  // Plan ports 4190-4199 are reserved for hubnx PDF.
  server: { port: 4190, strictPort: true },
});
