import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import type { ExtraNotice } from "@hubnx/web-parts/licenses";
import type { Plugin } from "vite";

// Run by Vite's build (vite.config.ts), never in the window.
const manifest = createRequire(import.meta.url).resolve("pdfjs-dist/package.json");
const root = dirname(manifest);
const folders = ["cmaps", "standard_fonts", "wasm", "iccs"];

// Keep the names pdf.js requests but ship the width-compatible Open Font License release.
function resourcePath(packageRoot: string, file: string): string {
  if (file === "standard_fonts/LICENSE_LIBERATION") return join(import.meta.dirname, "liberation", "LICENSE");
  if (file.startsWith("standard_fonts/Liberation")) return join(import.meta.dirname, "liberation", basename(file));
  return join(packageRoot, file);
}

const resources = [
  {
    name: "Adobe CMap resources", license: "BSD-3-Clause", source: "https://github.com/adobe-type-tools/cmap-resources",
    files: ["cmaps/LICENSE"],
  },
  {
    name: "Foxit fonts, from PDFium", license: "BSD-3-Clause", source: "https://pdfium.googlesource.com/pdfium/",
    files: ["standard_fonts/LICENSE_FOXIT"],
  },
  {
    name: "Liberation Sans 2.1.5", license: "OFL-1.1",
    source: "https://github.com/liberationfonts/liberation-fonts", files: ["standard_fonts/LICENSE_LIBERATION"],
  },
  {
    name: "JBIG2 decoder, from PDFium", license: "BSD-3-Clause AND Apache-2.0", source: "https://github.com/mozilla/pdf.js.jbig2",
    files: ["wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2"],
  },
  {
    name: "OpenJPEG", license: "BSD-2-Clause", source: "https://github.com/mozilla/pdf.js.openjpeg",
    files: ["wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG"],
  },
  {
    name: "qcms", license: "MIT", source: "https://github.com/mozilla/pdf.js.qcms",
    files: ["wasm/LICENSE_QCMS", "wasm/LICENSE_PDFJS_QCMS"],
  },
  {
    name: "Color profile CGATS001Compat-v2-micro", license: "CC0-1.0", source: "https://github.com/saucecontrol/Compact-ICC-Profiles",
    files: ["iccs/LICENSE"],
  },
];

/** A pdf.js update can add resources under new terms that the bundle's module list won't show. */
export function pdfjsNotices(packageRoot = root): ExtraNotice[] {
  const known = new Set(resources.flatMap(resource => resource.files));
  known.add("wasm/LICENSE_QUICKJS");
  known.add("wasm/LICENSE_PDFJS_QUICKJS");
  for (const folder of folders) {
    for (const file of readdirSync(join(packageRoot, folder))) {
      const path = `${folder}/${file}`;
      if (/(licen[cs]e|copying|notice)/i.test(file) && !known.has(path)) {
        throw new Error(`pdfjs-files: unknown license ${path}`);
      }
    }
  }
  return resources.map(({ files, ...notice }) => ({
    ...notice, text: files.map(file => readFileSync(resourcePath(packageRoot, file), "utf8").trim()).join("\n\n"),
  }));
}

/**
 * Ships the files pdf.js fetches while it reads a PDF: letter tables for Chinese, Japanese and Korean, fonts for a PDF
 * that brings none, picture decoders and a color profile, each with its license. pdf-loader.ts tells pdf.js where they are.
 */
export function pdfjsFiles(): Plugin {
  const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version: string };
  return {
    name: "pdfjs-files",
    generateBundle() {
      for (const folder of folders) {
        const source = join(root, folder);
        for (const file of readdirSync(source)) {
          // QuickJS runs the scripts inside a PDF, which this app never does.
          if (/quickjs/i.test(file)) continue;
          const path = `${folder}/${file}`;
          this.emitFile({ type: "asset", fileName: `assets/pdfjs-${version}/${path}`, source: readFileSync(resourcePath(root, path)) });
        }
      }
    },
  };
}
