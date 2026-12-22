// Versioned JSON-lines request and response contract between the window and the signing engine.
import { resolve } from "node:path";
import { isEngineErrorCode, toPlainEngineError, type EngineErrorCode } from "./errors.ts";

export const ENGINE_PROTOCOL_VERSION = 1 as const;
export const MAX_JSONL_LINE_BYTES = 16 * 1024 * 1024;

const COMMANDS = ["health", "list-tokens", "verify", "sign", "encrypt"] as const;
const SIGNING_LEVELS = ["B-B", "B-T", "B-LT", "B-LTA"] as const;
const SIGNING_INTENTS = ["approval", "certification"] as const;
const CERTIFICATION_PERMISSIONS = ["no-changes", "fill-forms", "fill-forms-and-comments"] as const;
const VERIFICATION_TIMES = ["now", "signing-time"] as const;

export type EngineCommand = (typeof COMMANDS)[number];
export type SigningLevel = (typeof SIGNING_LEVELS)[number];
export type SigningIntent = (typeof SIGNING_INTENTS)[number];
export type CertificationPermission = (typeof CERTIFICATION_PERMISSIONS)[number];
export type SigningCredential =
  | { kind: "pkcs12"; filePath: string; password: string }
  | { kind: "pkcs11"; modulePath: string; slotId: number; keyLabel: string; pin: string }
  | { kind: "self-signed"; commonName: string; passphrase?: string };

export interface VisibleSignatureMark {
  pageNumber: number;
  box: [number, number, number, number];
  signerName: string;
  reason?: string;
  location?: string;
  imagePngBase64?: string;
}

export type EngineRequestBody =
  | { command: "health" }
  | { command: "list-tokens" }
  | { command: "verify"; inputPath: string; verificationTime: (typeof VERIFICATION_TIMES)[number]; trustedFingerprints: readonly string[] }
  | {
      command: "sign"; inputPath: string; outputPath: string; level: SigningLevel; intent: SigningIntent;
      certificationPermission?: CertificationPermission; lockedFields: readonly string[]; timestampUrl?: string;
      refuseIfRevocationUnreachable: boolean; credential: SigningCredential; visibleMark?: VisibleSignatureMark;
    }
  | { command: "encrypt"; inputPath: string; outputPath: string; algorithm: "AES-256"; openPassword: string; ownerPassword?: string };

type Envelope = { protocolVersion: typeof ENGINE_PROTOCOL_VERSION; requestId: string };
export type EngineRequest = Envelope & EngineRequestBody;
export type EngineResponse = Envelope & { command: EngineCommand } & ({ ok: true; payload: Record<string, unknown> } | { ok: false; errorCode: EngineErrorCode });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);
const isNonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function assert(condition: boolean, requestId: string | null, code: "INVALID_REQUEST" | "PROTOCOL_ERROR" = "INVALID_REQUEST"): asserts condition {
  if (!condition) throw toPlainEngineError({ code, requestId });
}

function requireNonEmpty(value: unknown, requestId: string | null, code: "INVALID_REQUEST" | "PROTOCOL_ERROR" = "INVALID_REQUEST"): string {
  assert(isNonEmpty(value), requestId, code);
  return value;
}

function requireStringList(value: unknown, requestId: string): string[] {
  assert(Array.isArray(value) && value.every(isNonEmpty), requestId);
  return [...value];
}

function validateDistinctPaths(record: Record<string, unknown>, requestId: string): { inputPath: string; outputPath: string } {
  const inputPath = requireNonEmpty(record.inputPath, requestId);
  const outputPath = requireNonEmpty(record.outputPath, requestId);
  // Normalise before comparing so /docs/./a.pdf cannot overwrite /docs/a.pdf (plan.md Flow 2).
  // Path identity (symlinks, hard links, case) is checked by the engine against real files before writing.
  assert(resolve(inputPath.trim()) !== resolve(outputPath.trim()), requestId);
  return { inputPath, outputPath };
}

function validateCredential(value: unknown, requestId: string): SigningCredential {
  assert(isRecord(value), requestId);
  if (value.kind === "pkcs12") {
    const filePath = requireNonEmpty(value.filePath, requestId);
    assert(typeof value.password === "string", requestId);
    return { kind: "pkcs12", filePath, password: value.password };
  }
  if (value.kind === "pkcs11") {
    const modulePath = requireNonEmpty(value.modulePath, requestId);
    const keyLabel = requireNonEmpty(value.keyLabel, requestId);
    assert(
      typeof value.slotId === "number" && Number.isInteger(value.slotId) && value.slotId >= 0 &&
      typeof value.pin === "string" && value.pin.length > 0,
      requestId,
    );
    return { kind: "pkcs11", modulePath, slotId: value.slotId, keyLabel, pin: value.pin };
  }
  assert(value.kind === "self-signed", requestId);
  const commonName = requireNonEmpty(value.commonName, requestId);
  assert(value.passphrase === undefined || typeof value.passphrase === "string", requestId);
  return value.passphrase !== undefined
    ? { kind: "self-signed", commonName, passphrase: value.passphrase }
    : { kind: "self-signed", commonName };
}

function validateVisibleMark(value: unknown, requestId: string): VisibleSignatureMark {
  assert(
    isRecord(value) && typeof value.pageNumber === "number" && Number.isInteger(value.pageNumber) && value.pageNumber >= 1 &&
    Array.isArray(value.box) && value.box.length === 4 &&
    value.box.every((coordinate): coordinate is number => typeof coordinate === "number" && Number.isFinite(coordinate)),
    requestId,
  );
  const mark: VisibleSignatureMark = {
    pageNumber: value.pageNumber,
    box: [value.box[0]!, value.box[1]!, value.box[2]!, value.box[3]!],
    signerName: requireNonEmpty(value.signerName, requestId),
  };
  for (const field of ["reason", "location", "imagePngBase64"] as const) {
    if (value[field] !== undefined) {
      assert(typeof value[field] === "string", requestId);
      mark[field] = value[field];
    }
  }
  return mark;
}

function validateHttpsUrl(value: unknown, requestId: string): string {
  const trimmed = requireNonEmpty(value, requestId).trim();
  // WHATWG URL silently repairs missing slashes (e.g. "https:example.com"); require explicit https:// and a host.
  assert(/^https:\/\/[^/\\\s]/i.test(trimmed), requestId);
  let url: URL;
  try { url = new URL(trimmed); } catch { throw toPlainEngineError({ code: "INVALID_REQUEST", requestId }); }
  assert(url.protocol === "https:" && url.host.length > 0, requestId);
  return trimmed;
}

function validateEnvelope(value: unknown, code: "INVALID_REQUEST" | "PROTOCOL_ERROR") {
  assert(isRecord(value), null, code);
  const requestId = isNonEmpty(value.requestId) ? value.requestId : null;
  assert(value.protocolVersion === ENGINE_PROTOCOL_VERSION && requestId !== null, requestId, code);
  return { record: value, requestId };
}

export function validateEngineRequest(value: unknown): EngineRequest {
  const { record, requestId } = validateEnvelope(value, "INVALID_REQUEST");
  assert(isOneOf(COMMANDS, record.command), requestId);
  if (record.command === "health" || record.command === "list-tokens") {
    return { protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: record.command };
  }
  if (record.command === "verify") {
    const inputPath = requireNonEmpty(record.inputPath, requestId);
    assert(isOneOf(VERIFICATION_TIMES, record.verificationTime), requestId);
    return {
      protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: "verify", inputPath,
      verificationTime: record.verificationTime,
      trustedFingerprints: requireStringList(record.trustedFingerprints, requestId),
    };
  }
  if (record.command === "sign") {
    const { inputPath, outputPath } = validateDistinctPaths(record, requestId);
    assert(isOneOf(SIGNING_LEVELS, record.level) && isOneOf(SIGNING_INTENTS, record.intent) && typeof record.refuseIfRevocationUnreachable === "boolean", requestId);
    const request: Extract<EngineRequest, { command: "sign" }> = {
      protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: "sign", inputPath, outputPath,
      level: record.level, intent: record.intent,
      lockedFields: requireStringList(record.lockedFields, requestId),
      refuseIfRevocationUnreachable: record.refuseIfRevocationUnreachable,
      credential: validateCredential(record.credential, requestId),
    };
    if (record.certificationPermission !== undefined) {
      assert(isOneOf(CERTIFICATION_PERMISSIONS, record.certificationPermission), requestId);
      request.certificationPermission = record.certificationPermission;
    }
    if (record.timestampUrl !== undefined) request.timestampUrl = validateHttpsUrl(record.timestampUrl, requestId);
    if (record.visibleMark !== undefined) request.visibleMark = validateVisibleMark(record.visibleMark, requestId);
    return request;
  }
  const { inputPath, outputPath } = validateDistinctPaths(record, requestId);
  assert(record.algorithm === "AES-256" && typeof record.openPassword === "string" && record.openPassword.length > 0, requestId);
  const request: Extract<EngineRequest, { command: "encrypt" }> = {
    protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: "encrypt", inputPath, outputPath,
    algorithm: "AES-256", openPassword: record.openPassword,
  };
  if (record.ownerPassword !== undefined) {
    assert(typeof record.ownerPassword === "string" && record.ownerPassword.length > 0, requestId);
    request.ownerPassword = record.ownerPassword;
  }
  return request;
}

export function validateEngineResponse(value: unknown): EngineResponse {
  const { record, requestId } = validateEnvelope(value, "PROTOCOL_ERROR");
  assert(typeof record.ok === "boolean" && isOneOf(COMMANDS, record.command), requestId, "PROTOCOL_ERROR");
  if (record.ok) {
    assert(isRecord(record.payload), requestId, "PROTOCOL_ERROR");
    return { protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: record.command, ok: true, payload: record.payload };
  }
  assert(isEngineErrorCode(record.errorCode), requestId, "PROTOCOL_ERROR");
  // Never copy engine text into errors or onto the screen; keep only the validated code.
  return { protocolVersion: ENGINE_PROTOCOL_VERSION, requestId, command: record.command, ok: false, errorCode: record.errorCode };
}
