// Plain-word error contract for the signing engine bridge.
// Every failure maps to a fixed message by code; engine text is never copied.

// Flat English dictionary structured to merge into app/src/words.ts later.
export const engineErrorMessages = {
  WRONG_PIN: "That PIN was not accepted. Check it and try again.",
  PIN_LOCKED: "This smart card or security key is locked after too many wrong PIN tries. Unlock it with your issuer's tool before signing.",
  CERTIFICATE_EXPIRED: "This signing certificate has expired and can no longer be used to sign.",
  CERTIFICATE_REVOKED: "This signing certificate has been revoked by its issuer.",
  UNTRUSTED_ROOT: "This certificate's issuer is not in your trusted list.",
  REVOCATION_UNREACHABLE: "Could not reach the issuer to check whether this certificate was revoked.",
  TIMESTAMP_FAILED: "Could not get a trusted timestamp from the timestamp server.",
  TAMPER_DETECTED: "This PDF was changed after it was signed.",
  INVALID_PASSWORD: "That password did not unlock the file. Check it and try again.",
  TOKEN_NOT_FOUND: "Could not find the chosen smart card or security key. Make sure it is connected.",
  ENGINE_TIMEOUT: "The signing engine took too long to answer. Try again.",
  ENGINE_CRASHED: "The signing engine stopped unexpectedly. Try the action again.",
  INVALID_REQUEST: "The signing request could not be sent because some required details are invalid.",
  PROTOCOL_ERROR: "The signing engine sent a reply the app could not understand.",
} as const;

export type EngineErrorCode = keyof typeof engineErrorMessages;

export const isEngineErrorCode = (value: unknown): value is EngineErrorCode =>
  typeof value === "string" && Object.hasOwn(engineErrorMessages, value);

export class EngineBridgeError extends Error {
  readonly code: EngineErrorCode;
  readonly userMessage: string;
  readonly requestId: string | null;

  constructor(options: { code: EngineErrorCode; requestId?: string | null }) {
    const userMessage = engineErrorMessages[options.code];
    super(`[${options.code}] ${userMessage}`);
    this.name = "EngineBridgeError";
    this.code = options.code;
    this.userMessage = userMessage;
    this.requestId = options.requestId ?? null;
  }
}

export const toPlainEngineError = (options: { code: EngineErrorCode; requestId?: string | null }): EngineBridgeError =>
  new EngineBridgeError(options);
