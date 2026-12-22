import { expect, test, vi } from "vitest";
import { InvalidServerSettingsError, loadServerSettings, readServerSettings } from "./settings.ts";

const environment = {
  PDF_TABLE_NAME: "  sample-table ",
  PDF_DOCUMENT_BUCKET: "\tsample-bucket  ",
  PDF_SEAL_FUNCTION: " sample-sealer\n",
  PDF_MAX_DOCUMENT_BYTES: " 4096 ",
};

const expectedSettings = {
  tableName: "sample-table",
  documentBucket: "sample-bucket",
  sealFunction: "sample-sealer",
  maxDocumentBytes: 4096,
};

function settingsError(input: NodeJS.ProcessEnv): InvalidServerSettingsError {
  try {
    readServerSettings(input);
  } catch (error) {
    if (error instanceof InvalidServerSettingsError) return error;
    throw error;
  }
  throw new Error("Expected invalid server settings to be rejected.");
}

test("only the three trimmed resource names and the numeric byte limit are returned", () => {
  const settings = readServerSettings({ ...environment, UNRELATED: "private-value" });
  expect(settings).toStrictEqual(expectedSettings);
});

test("settings are frozen and independent of later environment changes", () => {
  const input = { ...environment };
  const settings = readServerSettings(input);
  input.PDF_DOCUMENT_BUCKET = "different-bucket";
  input.PDF_MAX_DOCUMENT_BYTES = "1";
  expect(Object.isFrozen(settings)).toBe(true);
  expect(settings).toStrictEqual(expectedSettings);
});

test("missing, blank and invalid settings are reported together in declaration order", () => {
  const error = settingsError({
    PDF_MAX_DOCUMENT_BYTES: "0",
    PDF_SEAL_FUNCTION: "",
    PDF_DOCUMENT_BUCKET: " \t ",
  });
  expect(error.name).toBe("InvalidServerSettingsError");
  expect(error.invalidNames).toEqual([
    "PDF_TABLE_NAME",
    "PDF_DOCUMENT_BUCKET",
    "PDF_SEAL_FUNCTION",
    "PDF_MAX_DOCUMENT_BYTES",
  ]);
  expect(error.message).toContain(error.invalidNames.join(", "));
});

test("a missing byte limit has no default", () => {
  const error = settingsError({ ...environment, PDF_MAX_DOCUMENT_BYTES: undefined });
  expect(error.invalidNames).toEqual(["PDF_MAX_DOCUMENT_BYTES"]);
});

test.each([" ", "0", "-1", "1.5", "9007199254740992", "4MB", "Infinity"])(
  "the byte limit rejects %j because it is not a positive safe integer",
  value => {
    const error = settingsError({ ...environment, PDF_MAX_DOCUMENT_BYTES: value });
    expect(error.invalidNames).toEqual(["PDF_MAX_DOCUMENT_BYTES"]);
  },
);

test.each([1, Number.MAX_SAFE_INTEGER])("the byte limit accepts %i bytes", value => {
  const settings = readServerSettings({ ...environment, PDF_MAX_DOCUMENT_BYTES: String(value) });
  expect(settings.maxDocumentBytes).toBe(value);
});

test("error messages and serialized errors omit supplied values and unrelated names", () => {
  const input = {
    ...environment,
    PDF_MAX_DOCUMENT_BYTES: "private-invalid-value",
    UNRELATED_SECRET: "private-unrelated-value",
  };
  const error = settingsError(input);
  const serialized = JSON.stringify(error);
  for (const secret of [...Object.values(input), "UNRELATED_SECRET"]) {
    expect(error.message).not.toContain(secret.trim());
    expect(serialized).not.toContain(secret.trim());
  }
});

test("startup reads the four settings from the process environment at call time", () => {
  try {
    for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value);
    expect(loadServerSettings()).toStrictEqual(expectedSettings);
    vi.stubEnv("PDF_TABLE_NAME", " ");
    expect(() => loadServerSettings()).toThrow(InvalidServerSettingsError);
  } finally {
    vi.unstubAllEnvs();
  }
});
