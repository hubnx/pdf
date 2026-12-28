import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { expect, test } from "vitest";
import { handwritingFonts, type SignatureScript } from "../signature/type.ts";
import {
  assertValidFontLicences,
  checkBundledFontFiles,
  checkFontLicences,
  FontLicenceCheckError,
  formatFontAttributions,
  typedFontManifest,
  type TypedFontAssetEntry,
} from "./font-manifest.ts";

function replaceFirstEntry(patch: Partial<TypedFontAssetEntry>): TypedFontAssetEntry[] {
  return [{ ...typedFontManifest[0]!, ...patch }, ...typedFontManifest.slice(1)];
}

test("live manifest lists every handwriting font with an allowed open-source licence", () => {
  expect(() => assertValidFontLicences({ manifest: typedFontManifest })).not.toThrow();
  expect(checkFontLicences({ manifest: typedFontManifest })).toEqual({ valid: true, violations: [] });
  expect(typedFontManifest).toHaveLength(handwritingFonts.length);
});

test("manifest covers all seven typed-signature scripts from the build plan", () => {
  const requiredScripts: readonly SignatureScript[] = [
    "latin", "chinese", "japanese", "korean", "arabic", "hebrew", "indic",
  ];
  const manifestScripts = new Set(typedFontManifest.map(entry => entry.script));
  expect(requiredScripts.every(script => manifestScripts.has(script))).toBe(true);
});

test.each(["Proprietary", "CC-BY-NC-4.0", "GPL-2.0-only", ""])(
  "disallowed font licence %j is refused loudly",
  licence => {
    const manifest = replaceFirstEntry({ licence });
    const result = checkFontLicences({ manifest });
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual([expect.objectContaining({ code: "disallowed-licence", fontId: "caveat" })]);
    try {
      assertValidFontLicences({ manifest });
      expect.unreachable("Expected FontLicenceCheckError");
    } catch (error) {
      expect(error).toBeInstanceOf(FontLicenceCheckError);
      expect((error as FontLicenceCheckError).violations).toEqual(result.violations);
    }
  },
);

test("missing required fonts and mismatched font specs are refused", () => {
  const missingResult = checkFontLicences({ manifest: typedFontManifest.slice(1) });
  expect(missingResult.valid).toBe(false);
  expect(missingResult.violations).toEqual([expect.objectContaining({ code: "missing-font", fontId: "caveat" })]);

  for (const patch of [{ displayName: "Wrong Name" }, { script: "arabic" as const }]) {
    const result = checkFontLicences({ manifest: replaceFirstEntry(patch) });
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual([expect.objectContaining({ code: "mismatched-spec", fontId: "caveat" })]);
  }
});

test("duplicate font IDs, duplicate file names, path traversal and unsupported extensions fail loudly", () => {
  const first = typedFontManifest[0]!;
  const duplicateId = checkFontLicences({ manifest: [...typedFontManifest, { ...first, fileName: "caveat-alt.woff2" }] });
  expect(duplicateId.violations).toEqual([expect.objectContaining({ code: "duplicate-font-id", fontId: first.fontId })]);

  const duplicateFile = checkFontLicences({ manifest: [...typedFontManifest, { ...first, fontId: "caveat-alt" }] });
  expect(duplicateFile.violations).toEqual([expect.objectContaining({ code: "duplicate-file-name", fileName: first.fileName })]);

  for (const badFileName of ["../evil.woff2", "nested/font.woff2", "nested\\font.woff2", "font.exe", ".woff2", ""]) {
    const result = checkFontLicences({ manifest: replaceFirstEntry({ fileName: badFileName }) });
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual([expect.objectContaining({ code: "invalid-file-name", fileName: badFileName })]);
  }
});

test("blank attribution or non-https source URL fails loudly", () => {
  const blankAttribution = checkFontLicences({ manifest: replaceFirstEntry({ attribution: "   " }) });
  expect(blankAttribution.valid).toBe(false);
  expect(blankAttribution.violations).toEqual([expect.objectContaining({ code: "missing-attribution", fontId: "caveat" })]);

  for (const badUrl of ["http://fonts.google.com/specimen/Caveat", "javascript:alert(1)", "not-a-url", ""]) {
    const result = checkFontLicences({ manifest: replaceFirstEntry({ sourceUrl: badUrl }) });
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual([expect.objectContaining({ code: "invalid-source-url", fontId: "caveat" })]);
  }
});

function checkFontFolder(folder: string) {
  // Check every asset, including font formats the manifest doesn't allow.
  const sourceAndText = new Set([".ts", ".md", ".txt"]);
  const bundledFileNames = readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter(file => !file.isDirectory() && file.name !== ".DS_Store" && file.name !== "LICENSE")
    .filter(file => !sourceAndText.has(extname(file.name).toLowerCase()))
    .map(file => relative(folder, join(file.parentPath, file.name)));
  return checkBundledFontFiles({ manifest: typedFontManifest, bundledFileNames }).violations;
}

test("every font file in the fonts folder is listed in the licence manifest", () => {
  expect(checkFontFolder(import.meta.dirname)).toEqual([]);
});

test("discovery reports unlisted fonts on disk even in formats the manifest forbids", ({ onTestFinished }) => {
  const folder = mkdtempSync(join(tmpdir(), "pdf-fonts-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "nested"));
  const extras = ["extra.woff2", "extra.woff", "type1.pfb", join("nested", "collection.TTC")];
  for (const name of [typedFontManifest[0]!.fileName, "LICENSE.txt", "LICENSE", ".DS_Store", ...extras]) {
    writeFileSync(join(folder, name), "");
  }
  const violations = checkFontFolder(folder);
  expect(violations).toHaveLength(extras.length);
  for (const fileName of extras) {
    expect(violations).toContainEqual(expect.objectContaining({ code: "unlisted-file", fileName }));
  }
});

test("formatFontAttributions outputs each font's display name, licence and attribution for /about/", () => {
  const lines = formatFontAttributions(typedFontManifest);
  expect(lines).toHaveLength(typedFontManifest.length);
  for (const [index, entry] of typedFontManifest.entries()) {
    expect(lines[index]).toBe(`${entry.displayName} — ${entry.licence} (${entry.attribution})`);
  }
});
