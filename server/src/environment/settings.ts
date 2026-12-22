export class InvalidServerSettingsError extends Error {
  readonly invalidNames: readonly string[];

  constructor(invalidNames: readonly string[]) {
    super(`Missing or invalid server settings: ${invalidNames.join(", ")}.`);
    this.name = "InvalidServerSettingsError";
    this.invalidNames = Object.freeze([...invalidNames]);
  }
}

export function readServerSettings(environment: NodeJS.ProcessEnv) {
  const invalidNames: string[] = [];

  function resourceName(name: string): string {
    const value = environment[name]?.trim() ?? "";
    if (!value) invalidNames.push(name);
    return value;
  }

  function byteCount(name: string): number {
    const value = Number(environment[name]);
    if (!Number.isSafeInteger(value) || value <= 0) invalidNames.push(name);
    return value;
  }

  const settings = {
    tableName: resourceName("PDF_TABLE_NAME"),
    documentBucket: resourceName("PDF_DOCUMENT_BUCKET"),
    sealFunction: resourceName("PDF_SEAL_FUNCTION"),
    maxDocumentBytes: byteCount("PDF_MAX_DOCUMENT_BYTES"),
  };
  if (invalidNames.length) throw new InvalidServerSettingsError(invalidNames);
  return Object.freeze(settings);
}

export function loadServerSettings() {
  return readServerSettings(process.env);
}
