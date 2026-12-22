import { expect, it } from "vitest";
import { summarizeVerificationResult } from "./summary.ts";
import { createSpotTrustStore, InvalidCertificateFingerprintError, normalizeSha256Fingerprint } from "./trust-store.ts";
import type { SignatureCheckEntry } from "./types.ts";

const fingerprint = "AB12".repeat(16);
const choice = { fingerprintSha256: "ab:12 ".repeat(16), signerLabel: "Ada", now: new Date(0), note: "In person" };

it("SHA-256 fingerprints accept spaces and colons and reject missing or non-hex digits", () => {
  expect(normalizeSha256Fingerprint(choice.fingerprintSha256)).toBe(fingerprint);
  for (const value of ["", "AB12", "A".repeat(65), "Z".repeat(64), "ﬀ".repeat(32)]) {
    expect(() => normalizeSha256Fingerprint(value)).toThrow(InvalidCertificateFingerprintError);
  }
});

function memoryStorage() {
  let saved: string | null = null;
  return { getItem: () => saved, setItem(_key: string, value: string) { saved = value; } };
}

it.each([
  [{}, "valid"], [{ trust: "self-signed" }, "valid"], [{ validity: "expired" }, "warning"],
  [{ validity: "revoked" }, "invalid"], [{ integrity: "modified-after-signing" }, "invalid"],
  [{ integrity: "shadow-attack-suspected" }, "invalid"],
] as const)("spot trust preserves %j and reports %s", (change, severity) => {
  const store = createSpotTrustStore({ storage: memoryStorage() });
  const entry: SignatureCheckEntry = {
    fieldName: "Buyer", signerName: "Ada", certificateFingerprintSha256: choice.fingerprintSha256, signedAtIso: null,
    trust: "untrusted", validity: "valid", integrity: "unchanged", legalLevel: "SES", hasVerifiedTimestamp: true, ...change,
  };
  store.trustCertificate(choice);
  const other = { ...entry, certificateFingerprintSha256: "F".repeat(64) };
  const updated = store.applyOverridesToResult({
    documentTitle: "Order", checkedAtIso: choice.now.toISOString(), verificationTimeMode: "now", signatures: [entry, other],
  });
  expect(updated.signatures).toEqual([{ ...entry, trust: "trusted-on-spot" }, other]);
  expect(entry.trust).not.toBe("trusted-on-spot");
  const summary = summarizeVerificationResult(updated);
  expect(summary.entries[0]!.badge.severity).toBe(severity);
  if (severity === "invalid") expect(summary.badge.severity).toBe("invalid");
});

it("revoking spot trust removes the saved override across store instances", () => {
  const storage = memoryStorage();
  const store = createSpotTrustStore({ storage });
  expect(() => store.trustCertificate({ ...choice, signerLabel: " " })).toThrow();
  store.trustCertificate(choice);
  const reopened = createSpotTrustStore({ storage });
  expect(reopened.list()).toEqual([{ fingerprintSha256: fingerprint, signerLabel: "Ada",
    trustedAtIso: choice.now.toISOString(), note: choice.note }]);
  expect(store.isTrusted(fingerprint)).toBe(true);
  expect(reopened.revokeTrust(fingerprint)).toBe(true);
  expect(store.isTrusted(choice.fingerprintSha256)).toBe(false);
  expect(store.revokeTrust(fingerprint)).toBe(false);
});
