export type SignatureIntegrityState =
  | "unchanged" | "allowed-changes-only" | "modified-after-signing" | "shadow-attack-suspected";
export type CertificateTrustState =
  | "trusted-aatl" | "trusted-eu-list" | "trusted-system" | "trusted-on-spot" | "untrusted" | "self-signed";
export type CertificateValidityState = "valid" | "expired" | "revoked" | "revocation-unknown";
export type SignatureLegalLevel = "QES" | "AdES" | "SES" | "unknown";
export type VerificationTimeMode = "now" | "signing-time";

export interface SignatureCheckEntry {
  fieldName: string;
  signerName: string;
  signerOrganisation?: string;
  certificateFingerprintSha256: string;
  signedAtIso: string | null;
  hasVerifiedTimestamp: boolean;
  timestampWarning?: string;
  integrity: SignatureIntegrityState;
  trust: CertificateTrustState;
  validity: CertificateValidityState;
  legalLevel: SignatureLegalLevel;
  padesLevel?: "B-B" | "B-T" | "B-LT" | "B-LTA";
}

export interface DocumentVerificationResult {
  documentTitle: string;
  checkedAtIso: string;
  verificationTimeMode: VerificationTimeMode;
  signatures: readonly SignatureCheckEntry[];
}
