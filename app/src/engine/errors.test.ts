import { describe, expect, test } from "vitest";
import { EngineBridgeError, engineErrorMessages, isEngineErrorCode, toPlainEngineError, type EngineErrorCode } from "./errors.ts";

describe("engine errors", () => {
  test("Rule: every error code maps to fixed plain words and unknown codes are rejected", () => {
    const codes = Object.keys(engineErrorMessages) as EngineErrorCode[];
    expect(codes.length).toBeGreaterThan(0);

    for (const code of codes) {
      expect(isEngineErrorCode(code)).toBe(true);
      const error = toPlainEngineError({ code, requestId: "req-1" });
      expect(error).toBeInstanceOf(EngineBridgeError);
      expect(error.name).toBe("EngineBridgeError");
      expect(error.code).toBe(code);
      expect(error.requestId).toBe("req-1");
      expect(error.userMessage).toBe(engineErrorMessages[code]);
      expect(error.message).toBe(`[${code}] ${engineErrorMessages[code]}`);
    }

    expect(isEngineErrorCode("UNKNOWN_CODE")).toBe(false);
    expect(isEngineErrorCode(42)).toBe(false);
  });

  test("Rule: engine text is never copied into errors, even on non-PIN codes", () => {
    for (const code of ["WRONG_PIN", "INVALID_PASSWORD", "PROTOCOL_ERROR", "ENGINE_CRASHED"] as const) {
      const error = toPlainEngineError({
        code,
        requestId: "req-2",
        detail: "PIN 849201 / password CorrectHorseBatteryStaple!",
        message: "-----BEGIN PRIVATE KEY-----secret",
      } as unknown as { code: EngineErrorCode; requestId: string });

      expect(error.userMessage).toBe(engineErrorMessages[code]);
      expect(error.message).toBe(`[${code}] ${engineErrorMessages[code]}`);
      expect(error.message).not.toContain("849201");
      expect(error.message).not.toContain("CorrectHorseBatteryStaple!");
      expect(error.message).not.toContain("PRIVATE KEY");
    }
  });
});
