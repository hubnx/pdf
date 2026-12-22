// R1 › Protect (docs/plan.md): "a password on the file (AES-256)."
// One place for the AES-256-only rule, password validation and output path naming.

export const REQUIRED_ENCRYPTION_ALGORITHM = "AES-256" as const;
export const MINIMUM_PASSWORD_LENGTH = 8;

// Flat English dictionary ready to merge into app/src/words.ts.
export const protectWords = {
  protectDialogTitle: "Protect PDF with a password",
  protectOpenPasswordLabel: "Password to open",
  protectConfirmPasswordLabel: "Confirm password",
  protectOwnerPasswordLabel: "Permissions password (optional)",
  protectShowPasswords: "Show passwords",
  protectHidePasswords: "Hide passwords",
  protectSubmitButton: "Protect PDF",
  protectCancelButton: "Cancel",
  protectErrorWeakAlgorithm: "Only AES-256 encryption is supported.",
  protectErrorEmptyInputPath: "Choose a PDF file to protect.",
  protectErrorInvalidMinimumLength: "Minimum password length must be a whole number of at least {minimumLength}.",
  protectErrorEmptyPassword: "Enter a password to open this PDF.",
  protectErrorShortPassword: "Use at least {minimumLength} characters for the open password.",
  protectErrorPasswordMismatch: "The two passwords do not match.",
  protectErrorEmptyOwnerPassword: "Enter a permissions password or leave it blank.",
  protectErrorShortOwnerPassword: "Use at least {minimumLength} characters for the permissions password.",
  protectErrorDuplicateOwnerPassword: "The permissions password must differ from the open password.",
  protectErrorOverwriteOriginal: "Save the protected PDF to a new file so the original stays untouched.",
  protectErrorSubmitFailed: "Could not protect this PDF.",
} as const;

// Fixed lookup guarantees no password character can ever appear in an error message.
const errorMessages = {
  WEAK_OR_INVALID_ENCRYPTION_ALGORITHM: protectWords.protectErrorWeakAlgorithm,
  EMPTY_INPUT_PATH: protectWords.protectErrorEmptyInputPath,
  INVALID_MINIMUM_LENGTH: protectWords.protectErrorInvalidMinimumLength,
  EMPTY_OPEN_PASSWORD: protectWords.protectErrorEmptyPassword,
  OPEN_PASSWORD_TOO_SHORT: protectWords.protectErrorShortPassword,
  OPEN_PASSWORD_MISMATCH: protectWords.protectErrorPasswordMismatch,
  EMPTY_OWNER_PASSWORD: protectWords.protectErrorEmptyOwnerPassword,
  OWNER_PASSWORD_TOO_SHORT: protectWords.protectErrorShortOwnerPassword,
  OWNER_PASSWORD_MATCHES_OPEN_PASSWORD: protectWords.protectErrorDuplicateOwnerPassword,
  OUTPUT_OVERWRITES_INPUT: protectWords.protectErrorOverwriteOriginal,
} as const;

export type PasswordProtectionErrorCode = keyof typeof errorMessages;

export class PasswordProtectionError extends Error {
  readonly code: PasswordProtectionErrorCode;
  readonly userMessage: string;

  constructor(code: PasswordProtectionErrorCode, minimumLength = MINIMUM_PASSWORD_LENGTH) {
    const message = errorMessages[code].replace("{minimumLength}", String(minimumLength));
    super(message);
    this.name = "PasswordProtectionError";
    this.code = code;
    this.userMessage = message;
  }
}

export interface ValidatedProtectOptions {
  inputPath: string;
  outputPath: string;
  algorithm: typeof REQUIRED_ENCRYPTION_ALGORITHM;
  openPassword: string;
  ownerPassword?: string;
}

// Browser-safe path canonicalization (no node:path) with case-insensitive NFC comparison
// so case-insensitive Windows and macOS volumes cannot overwrite the original PDF.
function normalizePathForComparison(filePath: string): string {
  const canonical = filePath.normalize("NFC").toLowerCase().replace(/\\/g, "/");
  let root = "";
  let rest = canonical;
  let absolute = false;

  const unc = /^(\/\/[^/]+\/[^/]+)(\/.*)?$/.exec(canonical);
  if (unc) {
    root = `${unc[1]}/`;
    rest = unc[2] ?? "";
    absolute = true;
  } else if (/^[a-z]:\//.test(canonical)) {
    root = canonical.slice(0, 3);
    rest = canonical.slice(3);
    absolute = true;
  } else if (/^[a-z]:/.test(canonical)) {
    root = canonical.slice(0, 2);
    rest = canonical.slice(2);
  } else if (canonical.startsWith("/")) {
    root = "/";
    rest = canonical.slice(1);
    absolute = true;
  }

  const segments: string[] = [];
  for (const segment of rest.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length > 0 && segments[segments.length - 1] !== "..") segments.pop();
      else if (!absolute) segments.push("..");
    } else {
      segments.push(segment);
    }
  }
  return `${root}${segments.join("/")}`;
}

export function deriveProtectedOutputPath(inputPath: string): string {
  const splitAt = Math.max(inputPath.lastIndexOf("/"), inputPath.lastIndexOf("\\"));
  const directory = splitAt >= 0 ? inputPath.slice(0, splitAt + 1) : "";
  const fileName = inputPath.slice(splitAt + 1);
  const dot = fileName.lastIndexOf(".");
  return dot > 0
    ? `${directory}${fileName.slice(0, dot)} (protected)${fileName.slice(dot)}`
    : `${directory}${fileName} (protected).pdf`;
}

function checkPassword(
  value: string, minimumLength: number,
  emptyCode: PasswordProtectionErrorCode, shortCode: PasswordProtectionErrorCode,
) {
  if (value.trim().length === 0) throw new PasswordProtectionError(emptyCode);
  if ([...value].length < minimumLength) throw new PasswordProtectionError(shortCode, minimumLength);
}

export function validateProtectOptions(options: {
  inputPath: string; outputPath?: string; algorithm?: string;
  openPassword: string; confirmOpenPassword: string; ownerPassword?: string; minimumLength?: number;
}): ValidatedProtectOptions {
  if (options.algorithm !== undefined && options.algorithm !== REQUIRED_ENCRYPTION_ALGORITHM) {
    throw new PasswordProtectionError("WEAK_OR_INVALID_ENCRYPTION_ALGORITHM");
  }
  if (options.inputPath.trim().length === 0) throw new PasswordProtectionError("EMPTY_INPUT_PATH");
  const outputPath = options.outputPath ?? deriveProtectedOutputPath(options.inputPath);
  if (
    outputPath.trim().length === 0
    || normalizePathForComparison(outputPath) === normalizePathForComparison(options.inputPath)
  ) {
    throw new PasswordProtectionError("OUTPUT_OVERWRITES_INPUT");
  }
  const minimumLength = options.minimumLength ?? MINIMUM_PASSWORD_LENGTH;
  if (!Number.isInteger(minimumLength) || minimumLength < MINIMUM_PASSWORD_LENGTH) {
    throw new PasswordProtectionError("INVALID_MINIMUM_LENGTH");
  }
  checkPassword(options.openPassword, minimumLength, "EMPTY_OPEN_PASSWORD", "OPEN_PASSWORD_TOO_SHORT");
  if (options.openPassword !== options.confirmOpenPassword) throw new PasswordProtectionError("OPEN_PASSWORD_MISMATCH");

  const validated: ValidatedProtectOptions = {
    inputPath: options.inputPath, outputPath, algorithm: REQUIRED_ENCRYPTION_ALGORITHM, openPassword: options.openPassword,
  };
  if (options.ownerPassword !== undefined) {
    checkPassword(options.ownerPassword, minimumLength, "EMPTY_OWNER_PASSWORD", "OWNER_PASSWORD_TOO_SHORT");
    if (options.ownerPassword === options.openPassword) throw new PasswordProtectionError("OWNER_PASSWORD_MATCHES_OPEN_PASSWORD");
    validated.ownerPassword = options.ownerPassword;
  }
  return validated;
}
