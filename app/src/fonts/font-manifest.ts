import { handwritingFonts, type HandwritingFontSpec, type SignatureScript } from "../signature/type.ts";

// Only open-source font licences compatible with AGPL-3.0 redistribution are permitted.
export const ALLOWED_FONT_LICENCES = ["OFL-1.1", "Apache-2.0", "MIT", "BSD-3-Clause", "UFL-1.0"] as const;
export const ALLOWED_FONT_EXTENSIONS = [".woff2", ".ttf", ".otf"] as const;

export type AllowedFontLicence = (typeof ALLOWED_FONT_LICENCES)[number];

export interface TypedFontAssetEntry {
  fontId: string;
  displayName: string;
  script: SignatureScript;
  fileName: string;
  licence: string;
  attribution: string;
  sourceUrl: string;
}

export type FontLicenceViolationCode =
  | "disallowed-licence"
  | "missing-font"
  | "mismatched-spec"
  | "duplicate-font-id"
  | "duplicate-file-name"
  | "invalid-file-name"
  | "missing-attribution"
  | "invalid-source-url"
  | "unlisted-file";

export interface FontLicenceViolation {
  fontId: string;
  fileName: string;
  code: FontLicenceViolationCode;
  message: string;
}

export interface FontLicenceCheckResult {
  valid: boolean;
  violations: readonly FontLicenceViolation[];
}

export interface CheckFontLicencesOptions {
  manifest: readonly TypedFontAssetEntry[];
  requiredFonts?: readonly HandwritingFontSpec[];
  allowedLicences?: readonly string[];
}

export interface CheckBundledFontFilesOptions {
  manifest: readonly TypedFontAssetEntry[];
  bundledFileNames: readonly string[];
}

export class FontLicenceCheckError extends Error {
  readonly violations: readonly FontLicenceViolation[];

  constructor(violations: readonly FontLicenceViolation[]) {
    const summary = violations.map(violation => `${violation.code}: ${violation.message}`).join("; ");
    super(`Font licence check failed (${violations.length}): ${summary}`);
    this.name = "FontLicenceCheckError";
    this.violations = Object.freeze([...violations]);
  }
}

function googleOflFont(
  entry: Omit<TypedFontAssetEntry, "licence" | "sourceUrl"> & { specimen: string },
): TypedFontAssetEntry {
  return Object.freeze({
    fontId: entry.fontId,
    displayName: entry.displayName,
    script: entry.script,
    fileName: entry.fileName,
    licence: "OFL-1.1",
    attribution: entry.attribution,
    sourceUrl: `https://fonts.google.com/specimen/${entry.specimen}`,
  });
}

export const typedFontManifest: readonly TypedFontAssetEntry[] = Object.freeze([
  googleOflFont({
    fontId: "caveat", displayName: "Caveat", script: "latin", fileName: "caveat-regular.woff2",
    attribution: "The Caveat Project Authors (Impallari Type)", specimen: "Caveat",
  }),
  googleOflFont({
    fontId: "dancing-script", displayName: "Dancing Script", script: "latin", fileName: "dancing-script-regular.woff2",
    attribution: "The Dancing Script Project Authors (Impallari Type)", specimen: "Dancing+Script",
  }),
  googleOflFont({
    fontId: "ma-shan-zheng", displayName: "Ma Shan Zheng", script: "chinese", fileName: "ma-shan-zheng-regular.woff2",
    attribution: "The Ma Shan Zheng Project Authors", specimen: "Ma+Shan+Zheng",
  }),
  googleOflFont({
    fontId: "yomogi", displayName: "Yomogi", script: "japanese", fileName: "yomogi-regular.woff2",
    attribution: "The Yomogi Project Authors", specimen: "Yomogi",
  }),
  googleOflFont({
    fontId: "nanum-pen-script", displayName: "Nanum Pen Script", script: "korean", fileName: "nanum-pen-script-regular.woff2",
    attribution: "Naver Corporation and Sandoll", specimen: "Nanum+Pen+Script",
  }),
  googleOflFont({
    fontId: "aref-ruqaa", displayName: "Aref Ruqaa", script: "arabic", fileName: "aref-ruqaa-regular.woff2",
    attribution: "The Aref Ruqaa Project Authors", specimen: "Aref+Ruqaa",
  }),
  googleOflFont({
    fontId: "gveret-levin", displayName: "Gveret Levin", script: "hebrew", fileName: "gveret-levin-regular.woff2",
    attribution: "The Gveret Levin Project Authors", specimen: "Gveret+Levin",
  }),
  googleOflFont({
    fontId: "kalam", displayName: "Kalam", script: "indic", fileName: "kalam-regular.woff2",
    attribution: "The Kalam Project Authors (Indian Type Foundry)", specimen: "Kalam",
  }),
]);

function isValidFontFileName(fileName: string): boolean {
  if (fileName.length === 0 || fileName !== fileName.trim()) return false;
  if (fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) return false;
  return ALLOWED_FONT_EXTENSIONS.some(
    extension => fileName.endsWith(extension) && fileName.length > extension.length,
  );
}

function isValidHttpsUrl(sourceUrl: string): boolean {
  if (sourceUrl.length === 0 || sourceUrl !== sourceUrl.trim()) return false;
  try {
    const parsed = new URL(sourceUrl);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function checkFontLicences({
  manifest,
  requiredFonts = handwritingFonts,
  allowedLicences = ALLOWED_FONT_LICENCES,
}: CheckFontLicencesOptions): FontLicenceCheckResult {
  const allowedLicenceSet = new Set(allowedLicences);
  const entriesByFontId = new Map<string, TypedFontAssetEntry>();
  const seenFileNames = new Set<string>();
  const violations: FontLicenceViolation[] = [];
  const record = (fontId: string, fileName: string, code: FontLicenceViolationCode, message: string) => {
    violations.push({ fontId, fileName, code, message });
  };

  for (const entry of manifest) {
    if (!allowedLicenceSet.has(entry.licence)) {
      record(entry.fontId, entry.fileName, "disallowed-licence", `Font "${entry.fontId}" uses disallowed licence "${entry.licence}".`);
    }
    if (!isValidFontFileName(entry.fileName)) {
      record(entry.fontId, entry.fileName, "invalid-file-name", `Font "${entry.fontId}" has invalid file name "${entry.fileName}".`);
    }
    if (entriesByFontId.has(entry.fontId)) {
      record(entry.fontId, entry.fileName, "duplicate-font-id", `Font ID "${entry.fontId}" appears more than once in the manifest.`);
    } else {
      entriesByFontId.set(entry.fontId, entry);
    }
    // Compare case-insensitively so macOS and Windows bundles never collide on file names.
    const normalizedFileName = entry.fileName.toLowerCase();
    if (normalizedFileName.length > 0 && seenFileNames.has(normalizedFileName)) {
      record(entry.fontId, entry.fileName, "duplicate-file-name", `Font file name "${entry.fileName}" appears more than once in the manifest.`);
    } else if (normalizedFileName.length > 0) {
      seenFileNames.add(normalizedFileName);
    }
    if (entry.attribution.trim().length === 0) {
      record(entry.fontId, entry.fileName, "missing-attribution", `Font "${entry.fontId}" is missing a licence attribution.`);
    }
    if (!isValidHttpsUrl(entry.sourceUrl)) {
      record(entry.fontId, entry.fileName, "invalid-source-url", `Font "${entry.fontId}" must have a valid https:// source URL.`);
    }
  }

  for (const requiredFont of requiredFonts) {
    const entry = entriesByFontId.get(requiredFont.id);
    if (!entry) {
      record(requiredFont.id, "", "missing-font", `Required typed-signature font "${requiredFont.id}" is missing from the manifest.`);
    } else if (entry.displayName !== requiredFont.displayName || entry.script !== requiredFont.script) {
      record(requiredFont.id, entry.fileName, "mismatched-spec", `Manifest entry for "${requiredFont.id}" does not match its handwriting font specification.`);
    }
  }

  return { valid: violations.length === 0, violations };
}

export function assertValidFontLicences(options: CheckFontLicencesOptions): void {
  const result = checkFontLicences(options);
  if (!result.valid) throw new FontLicenceCheckError(result.violations);
}

export function checkBundledFontFiles({
  manifest,
  bundledFileNames,
}: CheckBundledFontFilesOptions): FontLicenceCheckResult {
  const listedFiles = new Set(manifest.map(entry => entry.fileName));
  const violations: FontLicenceViolation[] = [];
  for (const fileName of bundledFileNames) {
    if (!listedFiles.has(fileName)) {
      violations.push({
        fontId: "",
        fileName,
        code: "unlisted-file",
        message: `Bundled font file "${fileName}" is not registered in the font licence manifest.`,
      });
    }
  }
  return { valid: violations.length === 0, violations };
}

export function formatFontAttributions(
  manifest: readonly TypedFontAssetEntry[] = typedFontManifest,
): readonly string[] {
  return manifest.map(entry => `${entry.displayName} — ${entry.licence} (${entry.attribution})`);
}
