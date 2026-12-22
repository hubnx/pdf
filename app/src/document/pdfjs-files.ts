import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

// Run by Vite's build (vite.config.ts), never in the window.

/**
 * Ships the files pdf.js fetches while it reads a PDF: letter tables for Chinese, Japanese and Korean, fonts for a PDF
 * that brings none, picture decoders and a color profile, each with its license. pdf-loader.ts tells pdf.js where they are.
 */
export function pdfjsFiles(): Plugin {
  const manifest = createRequire(import.meta.url).resolve("pdfjs-dist/package.json");
  const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version: string };
  return {
    name: "pdfjs-files",
    generateBundle() {
      for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
        const source = join(dirname(manifest), folder);
        for (const file of readdirSync(source)) {
          // QuickJS runs the scripts inside a PDF, which this app never does.
          if (/quickjs/i.test(file)) continue;
          this.emitFile({ type: "asset", fileName: `assets/pdfjs-${version}/${folder}/${file}`, source: readFileSync(join(source, file)) });
        }
      }
    },
  };
}
