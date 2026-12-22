import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { expect, test } from "vitest";
import {
  MINIMUM_PASSWORD_LENGTH,
  PasswordProtectionError,
  REQUIRED_ENCRYPTION_ALGORITHM,
  deriveProtectedOutputPath,
  validateProtectOptions,
  type PasswordProtectionErrorCode,
} from "./password-options.ts";

const OPEN = "Tr0ub4dor&3-secret";
const BASE = { inputPath: "/docs/taxes.pdf", openPassword: OPEN, confirmOpenPassword: OPEN };
type Options = Parameters<typeof validateProtectOptions>[0];

function expectRefusal(overrides: Partial<Options>, code: PasswordProtectionErrorCode, secrets: string[] = []) {
  let caught: unknown;
  try { validateProtectOptions({ ...BASE, ...overrides }); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(PasswordProtectionError);
  const error = caught as PasswordProtectionError;
  expect(error.code).toBe(code);
  for (const secret of secrets) {
    expect(error.message).not.toContain(secret);
    expect(error.userMessage).not.toContain(secret);
  }
  return error;
}

test("Rule: invalid algorithms, minimumLength, overwrite paths, blank/short/mismatched passwords are refused without leaking secrets", () => {
  expect(REQUIRED_ENCRYPTION_ALGORITHM).toBe("AES-256");
  expect(MINIMUM_PASSWORD_LENGTH).toBe(8);

  const cases: Array<[Partial<Options>, PasswordProtectionErrorCode, string[]?]> = [
    ...(["RC4", "AES-128", "none", ""] as const).map(
      (algorithm): [Partial<Options>, PasswordProtectionErrorCode, string[]] => [
        { algorithm }, "WEAK_OR_INVALID_ENCRYPTION_ALGORITHM", [OPEN],
      ],
    ),
    ...[0, -1, 7, 8.5, Number.NaN, Number.POSITIVE_INFINITY].map(
      (minimumLength): [Partial<Options>, PasswordProtectionErrorCode, string[]] => [
        { minimumLength, openPassword: "Z", confirmOpenPassword: "Z" }, "INVALID_MINIMUM_LENGTH", ["Z"],
      ],
    ),
    [{ inputPath: "" }, "EMPTY_INPUT_PATH", [OPEN]],
    ...["/docs/taxes.pdf", "/docs/./taxes.pdf", "/docs/sub/../taxes.pdf", "/docs/TAXES.pdf", "/DOCS/sub/../TAXES.PDF", ""].map(
      (outputPath): [Partial<Options>, PasswordProtectionErrorCode, string[]] => [
        { outputPath }, "OUTPUT_OVERWRITES_INPUT", [OPEN],
      ],
    ),
    [{ inputPath: "taxes.pdf", outputPath: "./TAXES.pdf" }, "OUTPUT_OVERWRITES_INPUT", [OPEN]],
    [
      { inputPath: "C:\\Users\\Alex\\Documents\\taxes.pdf", outputPath: "c:/users/alex/documents/sub/../TAXES.pdf" },
      "OUTPUT_OVERWRITES_INPUT",
      [OPEN],
    ],
    [
      { inputPath: "\\\\server\\share\\docs\\taxes.pdf", outputPath: "//SERVER/Share/docs/./TAXES.pdf" },
      "OUTPUT_OVERWRITES_INPUT",
      [OPEN],
    ],
    [{ inputPath: "/docs/caf\u00e9.pdf", outputPath: "/docs/cafe\u0301.pdf" }, "OUTPUT_OVERWRITES_INPUT", [OPEN]],
    [{ openPassword: "", confirmOpenPassword: "" }, "EMPTY_OPEN_PASSWORD"],
    [{ openPassword: "        ", confirmOpenPassword: "        " }, "EMPTY_OPEN_PASSWORD"],
    [{ openPassword: "Ab1!xyz", confirmOpenPassword: "Ab1!xyz" }, "OPEN_PASSWORD_TOO_SHORT", ["Ab1!xyz"]],
    [{ openPassword: "🔒🔑🛡️📄", confirmOpenPassword: "🔒🔑🛡️📄" }, "OPEN_PASSWORD_TOO_SHORT", ["🔒🔑🛡️📄"]],
    [{ confirmOpenPassword: "DifferentSecret99!" }, "OPEN_PASSWORD_MISMATCH", [OPEN, "DifferentSecret99!"]],
    [{ ownerPassword: "" }, "EMPTY_OWNER_PASSWORD", [OPEN]],
    [{ ownerPassword: "        " }, "EMPTY_OWNER_PASSWORD", [OPEN]],
    [{ ownerPassword: "Own!12" }, "OWNER_PASSWORD_TOO_SHORT", [OPEN, "Own!12"]],
    [{ ownerPassword: "🔒🔑🛡️📄" }, "OWNER_PASSWORD_TOO_SHORT", [OPEN, "🔒🔑🛡️📄"]],
    [{ ownerPassword: OPEN }, "OWNER_PASSWORD_MATCHES_OPEN_PASSWORD", [OPEN]],
  ];

  for (const [overrides, code, secrets] of cases) expectRefusal(overrides, code, secrets);
});

test("Rule: minimum-length errors report the active minimum length", () => {
  const shortTen = "ten-chars!";
  for (const [overrides, code] of [
    [{ minimumLength: 12, openPassword: shortTen, confirmOpenPassword: shortTen }, "OPEN_PASSWORD_TOO_SHORT"],
    [{ minimumLength: 12, ownerPassword: shortTen }, "OWNER_PASSWORD_TOO_SHORT"],
  ] as const) {
    const error = expectRefusal(overrides, code, [OPEN, shortTen]);
    expect(error.message).toContain("12");
    expect(error.message).not.toContain("8");
  }
});

test("Rule: valid inputs preserve passwords verbatim, count code points, and derive (protected).pdf paths", () => {
  const spacedOpen = "  keep spaces around  ";
  const spacedOwner = "  owner secret pass  ";
  const eightEmoji = "🔒🔑📦📄🔐📋✅🗝";
  expect([...eightEmoji].length).toBe(MINIMUM_PASSWORD_LENGTH);

  const posix = validateProtectOptions({ inputPath: "/dir/taxes.pdf", openPassword: spacedOpen, confirmOpenPassword: spacedOpen });
  expect(posix).toEqual({
    inputPath: "/dir/taxes.pdf", outputPath: "/dir/taxes (protected).pdf", algorithm: "AES-256", openPassword: spacedOpen,
  });
  expect("ownerPassword" in posix).toBe(false);

  expect(validateProtectOptions({
    inputPath: "C:\\Users\\Alex\\Documents\\taxes.pdf", algorithm: "AES-256",
    openPassword: eightEmoji, confirmOpenPassword: eightEmoji, ownerPassword: spacedOwner,
  })).toEqual({
    inputPath: "C:\\Users\\Alex\\Documents\\taxes.pdf", outputPath: "C:\\Users\\Alex\\Documents\\taxes (protected).pdf",
    algorithm: "AES-256", openPassword: eightEmoji, ownerPassword: spacedOwner,
  });

  expect(deriveProtectedOutputPath("/dir.v1/taxes")).toBe("/dir.v1/taxes (protected).pdf");
  expect(deriveProtectedOutputPath("/dir/taxes (protected).pdf")).not.toBe("/dir/taxes (protected).pdf");
  expect(validateProtectOptions({
    inputPath: "taxes.pdf", outputPath: "../taxes.pdf", openPassword: OPEN, confirmOpenPassword: OPEN,
  }).outputPath).toBe("../taxes.pdf");
  expect(validateProtectOptions({
    inputPath: "/docs/report #1.pdf", outputPath: "/docs/report #2.pdf", openPassword: OPEN, confirmOpenPassword: OPEN,
  }).outputPath).toBe("/docs/report #2.pdf");
});

test("Rule: protect browser modules import no Node built-ins so web builds stay self-contained", () => {
  for (const file of ["./password-options.ts", "./protect-dialog.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const specifiers = [
      ...source.matchAll(/\b(?:import|export)\b[^"']*?\bfrom\s*["']([^"']+)["']/g),
      ...source.matchAll(/\bimport\s+["']([^"']+)["']/g),
      ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
    ].map((match) => match[1]!);
    expect(specifiers.filter((specifier) => isBuiltin(specifier))).toEqual([]);
  }
});
