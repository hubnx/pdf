import { describe, expect, test } from "vitest";
import { EngineBridgeError, engineErrorMessages, toPlainEngineError } from "./errors.ts";
import { ENGINE_PROTOCOL_VERSION, validateEngineRequest, validateEngineResponse, type EngineRequest } from "./protocol.ts";

const baseSign: Extract<EngineRequest, { command: "sign" }> = {
  protocolVersion: ENGINE_PROTOCOL_VERSION,
  requestId: "req-sign",
  command: "sign",
  inputPath: "/docs/a.pdf",
  outputPath: "/docs/a (signed).pdf",
  level: "B-LT",
  intent: "approval",
  lockedFields: [],
  refuseIfRevocationUnreachable: true,
  credential: { kind: "self-signed", commonName: "Ada" },
};

const baseEncrypt: Extract<EngineRequest, { command: "encrypt" }> = {
  protocolVersion: ENGINE_PROTOCOL_VERSION,
  requestId: "req-enc",
  command: "encrypt",
  inputPath: "/docs/a.pdf",
  outputPath: "/docs/a (protected).pdf",
  algorithm: "AES-256",
  openPassword: "open-secret",
};

function expectErrorCode(fn: () => unknown, code: "INVALID_REQUEST" | "PROTOCOL_ERROR") {
  expect(fn).toThrow(EngineBridgeError);
  try { fn(); } catch (error) { expect((error as EngineBridgeError).code).toBe(code); }
}

describe("engine protocol validation", () => {
  test("Rule: valid requests and ok responses pass validation", () => {
    const validRequests: readonly EngineRequest[] = [
      { protocolVersion: 1, requestId: "r1", command: "health" },
      { protocolVersion: 1, requestId: "r2", command: "list-tokens" },
      { protocolVersion: 1, requestId: "r3", command: "verify", inputPath: "/docs/signed.pdf", verificationTime: "signing-time", trustedFingerprints: ["AB:CD"] },
      {
        ...baseSign,
        intent: "certification",
        certificationPermission: "fill-forms",
        lockedFields: ["SignerName"],
        timestampUrl: "https://timestamp.example.com/tsa",
        credential: { kind: "pkcs12", filePath: "/keys/id.p12", password: "secret" },
        visibleMark: { pageNumber: 1, box: [72, 72, 240, 132], signerName: "Ada", reason: "Approved", location: "London", imagePngBase64: "iVBORw0KGgo=" },
      },
      { ...baseSign, level: "B-LTA", credential: { kind: "pkcs11", modulePath: "/lib/opensc.so", slotId: 0, keyLabel: "PIV", pin: "123456" } },
      baseSign,
      { ...baseEncrypt, ownerPassword: "owner-secret" },
    ];
    for (const request of validRequests) expect(validateEngineRequest(request)).toEqual(request);

    const okReply = { protocolVersion: 1 as const, requestId: "r1", command: "health" as const, ok: true as const, payload: { ready: true } };
    expect(validateEngineResponse(okReply)).toEqual(okReply);
  });

  test("Rule: error responses strip engine text and keep only the validated error code", () => {
    const validated = validateEngineResponse({
      protocolVersion: 1,
      requestId: "r5",
      command: "sign",
      ok: false,
      errorCode: "WRONG_PIN",
      message: "PIN 849201 rejected for user password CorrectHorse",
    });

    expect(validated).toEqual({ protocolVersion: 1, requestId: "r5", command: "sign", ok: false, errorCode: "WRONG_PIN" });
    expect("message" in validated).toBe(false);
    expect(JSON.stringify(validated)).not.toContain("849201");
    expect(JSON.stringify(validated)).not.toContain("CorrectHorse");
    if (!validated.ok) {
      expect(toPlainEngineError({ code: validated.errorCode, requestId: validated.requestId }).userMessage).toBe(engineErrorMessages.WRONG_PIN);
    }
  });

  test("Rule: normalised path comparison refuses overwrite aliases like /docs/./a.pdf", () => {
    expectErrorCode(() => validateEngineRequest({ ...baseSign, outputPath: "/docs/./a.pdf" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, outputPath: "/docs/sub/../a.pdf" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseEncrypt, outputPath: "/docs/./a.pdf" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseEncrypt, outputPath: baseEncrypt.inputPath }), "INVALID_REQUEST");
  });

  test("Rule: request validation returns a new object with checked fields only and rejects invalid nested fields", () => {
    const lockedFields = ["SignerName"];
    const box: [number, number, number, number] = [10, 20, 100, 60];
    const input = {
      ...baseSign,
      lockedFields,
      extraTopLevel: "must-be-dropped",
      credential: { kind: "self-signed" as const, commonName: "Ada", extraCredential: "drop" },
      visibleMark: { pageNumber: 1, box, signerName: "Ada", extraMark: "drop" },
    };

    const validated = validateEngineRequest(input);
    expect(validated).not.toBe(input);
    expect("extraTopLevel" in validated).toBe(false);
    expect(validated.command).toBe("sign");
    if (validated.command === "sign") {
      expect("extraCredential" in validated.credential).toBe(false);
      expect(validated.visibleMark && "extraMark" in validated.visibleMark).toBe(false);
      lockedFields.push("Mutated");
      box[0] = 999;
      expect(validated.lockedFields).toEqual(["SignerName"]);
      expect(validated.visibleMark?.box).toEqual([10, 20, 100, 60]);
    }

    expectErrorCode(() => validateEngineRequest({ ...baseSign, lockedFields: [123] }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, lockedFields: ["   "] }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ protocolVersion: 1, requestId: "r3", command: "verify", inputPath: "/a.pdf", verificationTime: "now", trustedFingerprints: [42] }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ protocolVersion: 1, requestId: "r3", command: "verify", inputPath: "/a.pdf", verificationTime: "now", trustedFingerprints: [" "] }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, credential: { kind: "self-signed", commonName: "Ada", passphrase: 123 } }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, visibleMark: { pageNumber: 1, box: [0, 0, 10, 10], signerName: "Ada", reason: 99 } }), "INVALID_REQUEST");
  });

  test("Rule: unsafe or malformed requests and responses are refused loudly", () => {
    expectErrorCode(() => validateEngineRequest({ protocolVersion: 2, requestId: "r1", command: "health" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ protocolVersion: 1, requestId: "   ", command: "health" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ protocolVersion: 1, requestId: "r2", command: "shell-exec" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseEncrypt, algorithm: "RC4" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseEncrypt, algorithm: "AES-128" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, timestampUrl: "http://insecure.example.com/tsa" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, timestampUrl: "https:example.com" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, timestampUrl: "https:/example.com/tsa" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, timestampUrl: "https://" }), "INVALID_REQUEST");
    expectErrorCode(() => validateEngineRequest({ ...baseSign, timestampUrl: "https:///tsa" }), "INVALID_REQUEST");

    expectErrorCode(() => validateEngineResponse({ protocolVersion: 2, requestId: "r1", command: "health", ok: true, payload: {} }), "PROTOCOL_ERROR");
    expectErrorCode(() => validateEngineResponse({ protocolVersion: 1, requestId: "r1", command: "sign", ok: false, errorCode: "NOT_A_CODE" }), "PROTOCOL_ERROR");
    expectErrorCode(() => validateEngineResponse({ protocolVersion: 1, requestId: "r1", ok: false, errorCode: "WRONG_PIN" }), "PROTOCOL_ERROR");
  });
});
