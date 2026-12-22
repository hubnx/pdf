import { expect, it } from "vitest";
import { summarizeVerificationResult } from "./summary.ts";
import type { SignatureCheckEntry } from "./types.ts";

const clean: SignatureCheckEntry = {
  fieldName: "Approval", signerName: "Ada Lee", certificateFingerprintSha256: "ABCD",
  signedAtIso: "2026-05-14T11:15:00+02:00", hasVerifiedTimestamp: true,
  integrity: "unchanged", trust: "trusted-aatl", validity: "valid", legalLevel: "QES",
};
function report(...signatures: SignatureCheckEntry[]) {
  return summarizeVerificationResult({
    documentTitle: "Contract", checkedAtIso: "2026-05-15T12:00:00Z", verificationTimeMode: "now", signatures,
  });
}

it.each(["trusted-aatl", "trusted-eu-list", "trusted-system", "trusted-on-spot"] as const)(
  "a clean %s signature gets a green word, icon and plain explanation", trust => {
    const { badge, firstLine, reasons } = report({ ...clean, trust });
    expect(badge).toEqual({ severity: "valid", colourToken: "report-valid", wordLabel: "Valid", iconName: "check-circle" });
    expect(firstLine).toMatch(/Ada Lee.*14 May 2026.*09:15.*QES.*unchanged.*valid and trusted/);
    expect(reasons).toEqual([]);
  });

it.each([
  [{ integrity: "modified-after-signing" }, /modified after signing/i],
  [{ integrity: "shadow-attack-suspected" }, /tampering.*shadow attack/i],
  [{ validity: "revoked" }, /revoked/i],
] as const)("a valid signature cannot mask %j", (change, reason) => {
  const { badge, firstLine, entries } = report(clean, { ...clean, ...change, signerName: "Sam" });
  expect(badge).toMatchObject({ severity: "invalid", wordLabel: "Invalid", iconName: "x-circle" });
  expect(firstLine).toContain("Sam");
  expect(firstLine).toMatch(reason);
  expect(entries.map(entry => entry.badge.severity)).toEqual(["valid", "invalid"]);
});

it.each([
  [{ trust: "untrusted" }, /untrusted/i], [{ trust: "self-signed" }, /self-signed/i],
  [{ validity: "expired" }, /expired/i], [{ validity: "revocation-unknown" }, /could not check.*revoked/i],
  [{ integrity: "allowed-changes-only" }, /allowed changes/i],
  [{ timestampWarning: "Clock mismatch" }, /Clock mismatch/],
  [{ timestampWarning: "" }, /timestamp warning/i],
  [{ timestampWarning: "   " }, /timestamp warning/i],
  [{ timestampWarning: "\u200b" }, /timestamp warning/i],
  [{ hasVerifiedTimestamp: false }, /no verified timestamp/i],
] as const)("%j gives an amber warning with the reason", (change, reason) => {
  const { badge, firstLine, reasons } = report(clean, { ...clean, ...change });
  expect(badge).toMatchObject({ severity: "warning", wordLabel: "Check details", iconName: "alert-triangle" });
  expect(firstLine).toMatch(reason);
  expect(reasons.join(" ")).toMatch(reason);
});

it("an unsigned PDF needs attention", () => {
  expect(report().badge.severity).toBe("warning");
  expect(report().firstLine).toBe("No digital signatures found in this PDF");
});

it("all badges use report colours, never the accent", () => {
  const { badge, entries } = report(clean, { ...clean, validity: "expired" }, { ...clean, validity: "revoked" });
  expect(badge.colourToken).toBe("report-invalid");
  expect(entries.map(entry => entry.badge.colourToken)).toEqual(["report-valid", "report-warning", "report-invalid"]);
});

it.each([
  ["valid", "valid"], ["expired", "warning"], ["revoked", "invalid"],
] as const)("a caller cannot change the %s certificate's badge for later reports", (validity, severity) => {
  const signature = { ...clean, validity };
  const { badge } = report(signature);
  expect(Reflect.set(badge, "severity", severity === "valid" ? "invalid" : "valid")).toBe(false);
  expect(report(signature).badge.severity).toBe(severity);
});
