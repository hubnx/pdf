import { isBlankText } from "../signature/type.ts";
import type { DocumentVerificationResult, SignatureCheckEntry } from "./types.ts";

export type ReportSeverity = "valid" | "warning" | "invalid";
export interface ReportStatusBadge {
  readonly severity: ReportSeverity;
  readonly colourToken: "report-valid" | "report-warning" | "report-invalid";
  readonly wordLabel: "Valid" | "Check details" | "Invalid";
  readonly iconName: "check-circle" | "alert-triangle" | "x-circle";
}

export interface SignatureReportSummary {
  badge: ReportStatusBadge;
  firstLine: string;
  reasons: readonly string[];
  entries: readonly {
    fieldName: string;
    badge: ReportStatusBadge;
    headline: string;
    details: readonly string[];
  }[];
}

export const reportWords = {
  validLabel: "Valid", warningLabel: "Check details", invalidLabel: "Invalid",
  unsigned: "No digital signatures found in this PDF",
  signed: "signed", unknownTime: "signing time unknown", unknownLevel: "legal level unknown",
  unchanged: "The PDF is unchanged.",
  "allowed-changes-only": "Only allowed changes were made after signing.",
  "modified-after-signing": "The PDF was modified after signing.",
  "shadow-attack-suspected": "Possible tampering detected (suspected shadow attack).",
  certificate: "The certificate is", validCertificate: "The certificate is valid and",
  "trusted-aatl": "trusted through Adobe’s trust list",
  "trusted-eu-list": "trusted through the EU trust lists",
  "trusted-system": "trusted by this device",
  "trusted-on-spot": "trusted by you",
  untrusted: "untrusted", "self-signed": "self-signed",
  expired: "The certificate has expired.", revoked: "The certificate has been revoked.",
  "revocation-unknown": "We could not check whether the certificate was revoked.",
  noTimestamp: "No verified timestamp.", timestampWarning: "Timestamp warning.",
  details: "Signature details", trust: "Trust this certificate", compare: "Compare signed version",
  now: "Check as of today", signingTime: "Check at signing time", save: "Save report",
} as const;

const words = reportWords;
const badges = {
  valid: Object.freeze({
    severity: "valid", colourToken: "report-valid", wordLabel: words.validLabel, iconName: "check-circle",
  }),
  warning: Object.freeze({
    severity: "warning", colourToken: "report-warning", wordLabel: words.warningLabel, iconName: "alert-triangle",
  }),
  invalid: Object.freeze({
    severity: "invalid", colourToken: "report-invalid", wordLabel: words.invalidLabel, iconName: "x-circle",
  }),
} as const satisfies Record<ReportSeverity, ReportStatusBadge>;

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });

export function isCertificateTrusted({ trust }: SignatureCheckEntry) {
  return trust === "trusted-aatl" || trust === "trusted-eu-list"
    || trust === "trusted-system" || trust === "trusted-on-spot";
}

function summarizeEntry(entry: SignatureCheckEntry) {
  const { fieldName, signerName, signedAtIso, integrity, trust, validity, legalLevel, timestampWarning } = entry;
  const signedAt = signedAtIso === null ? NaN : Date.parse(signedAtIso);
  const time = Number.isNaN(signedAt) ? words.unknownTime : date.format(signedAt);
  const level = legalLevel === "unknown" ? words.unknownLevel : legalLevel;
  const headline = `${signerName} ${words.signed} (${time}, ${level}).`;
  const trusted = isCertificateTrusted(entry);
  const certificate = trusted && validity === "valid" ? words.validCertificate : words.certificate;
  const trustLine = `${certificate} ${words[trust]}.`;
  const issues: string[] = [];
  if (validity !== "valid") issues.push(words[validity]);
  if (!entry.hasVerifiedTimestamp) issues.push(words.noTimestamp);
  if (timestampWarning !== undefined) {
    issues.push(isBlankText(timestampWarning) ? words.timestampWarning : timestampWarning.trim());
  }
  const details = [words[integrity], trustLine, ...issues];
  const reasons: string[] = [];
  if (integrity !== "unchanged") reasons.push(words[integrity]);
  if (!trusted) reasons.push(trustLine);
  reasons.push(...issues);
  const invalid = integrity === "modified-after-signing" || integrity === "shadow-attack-suspected"
    || validity === "revoked";
  const badge = invalid ? badges.invalid : reasons.length ? badges.warning : badges.valid;
  return { fieldName, headline, details, badge, reasons };
}

export function summarizeVerificationResult(result: DocumentVerificationResult): SignatureReportSummary {
  const entries = result.signatures.map(summarizeEntry);
  // Lead with the worst finding even when a clean signature came first.
  const lead = entries.find(entry => entry.badge.severity === "invalid")
    ?? entries.find(entry => entry.badge.severity === "warning") ?? entries[0];
  if (!lead) return { badge: badges.warning, firstLine: words.unsigned, reasons: [words.unsigned], entries };
  return {
    badge: lead.badge,
    firstLine: [lead.headline, ...lead.details].join(" "),
    reasons: entries.flatMap(entry => entry.reasons),
    entries,
  };
}
