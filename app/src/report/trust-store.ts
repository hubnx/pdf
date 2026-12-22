import type { DocumentVerificationResult } from "./types.ts";

export interface TrustedCertificateOverride {
  fingerprintSha256: string;
  signerLabel: string;
  trustedAtIso: string;
  note?: string;
}

export class InvalidCertificateFingerprintError extends Error {
  readonly code = "INVALID_FINGERPRINT";
  constructor() {
    super("A SHA-256 fingerprint must contain exactly 64 hexadecimal characters.");
    this.name = "InvalidCertificateFingerprintError";
  }
}

export function normalizeSha256Fingerprint(rawFingerprint: string): string {
  const digits = rawFingerprint.replace(/[: ]/g, "");
  // Validate before uppercasing because some non-ASCII characters expand to ASCII letters.
  if (!/^[0-9A-Fa-f]{64}$/.test(digits)) throw new InvalidCertificateFingerprintError();
  return digits.toUpperCase();
}

const storageKey = "hubnx-pdf-trusted-certificates";

export function createSpotTrustStore({ storage }: { storage: Pick<Storage, "getItem" | "setItem"> }) {
  // Read once per operation so a revocation in another window takes effect on the next check.
  function read() {
    const entries: TrustedCertificateOverride[] = JSON.parse(storage.getItem(storageKey) ?? "[]");
    return new Map(entries.map(entry => [entry.fingerprintSha256, entry]));
  }
  function save(entries: Map<string, TrustedCertificateOverride>) {
    storage.setItem(storageKey, JSON.stringify([...entries.values()]));
  }

  return {
    trustCertificate({ fingerprintSha256, signerLabel, now, note }: {
      fingerprintSha256: string; signerLabel: string; now: Date; note?: string;
    }): TrustedCertificateOverride {
      if (!signerLabel.trim()) throw new RangeError("Enter a signer name to trust this certificate.");
      const fingerprint = normalizeSha256Fingerprint(fingerprintSha256);
      const entry: TrustedCertificateOverride = {
        fingerprintSha256: fingerprint, signerLabel: signerLabel.trim(), trustedAtIso: now.toISOString(),
      };
      if (note !== undefined) entry.note = note;
      save(read().set(fingerprint, entry));
      return entry;
    },
    isTrusted(fingerprintSha256: string) {
      return read().has(normalizeSha256Fingerprint(fingerprintSha256));
    },
    revokeTrust(fingerprintSha256: string) {
      const entries = read();
      if (!entries.delete(normalizeSha256Fingerprint(fingerprintSha256))) return false;
      save(entries);
      return true;
    },
    list(): readonly TrustedCertificateOverride[] {
      return [...read().values()];
    },
    applyOverridesToResult(result: DocumentVerificationResult): DocumentVerificationResult {
      const entries = read();
      const signatures = result.signatures.map(entry => {
        if (entry.trust !== "untrusted" && entry.trust !== "self-signed") return entry;
        const fingerprint = normalizeSha256Fingerprint(entry.certificateFingerprintSha256);
        return entries.has(fingerprint) ? { ...entry, trust: "trusted-on-spot" as const } : entry;
      });
      return { ...result, signatures };
    },
  };
}
