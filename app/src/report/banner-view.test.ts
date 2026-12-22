// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { renderReportBanner } from "./banner-view.ts";
import type { DocumentVerificationResult, SignatureCheckEntry } from "./types.ts";

const signer: SignatureCheckEntry = {
  fieldName: "Buyer", signerName: "Jo <Lee>", certificateFingerprintSha256: "ABCD",
  signedAtIso: null, hasVerifiedTimestamp: false, integrity: "unchanged",
  trust: "self-signed", validity: "valid", legalLevel: "SES",
};
const result: DocumentVerificationResult = {
  documentTitle: "Sale", checkedAtIso: "2026-05-15T12:00:00Z", verificationTimeMode: "now",
  signatures: [signer, { ...signer, fieldName: "Seller", trust: "trusted-system" }],
};

it("the status has a word, icon and plain line with accessible signature details", () => {
  const container = document.createElement("div");
  renderReportBanner({ container, result });
  const status = container.querySelector('[role="status"]')!;
  expect(status.getAttribute("data-severity")).toBe("warning");
  expect(status.getAttribute("data-colour-token")).toBe("report-warning");
  expect(status.querySelector('[data-icon="alert-triangle"][aria-hidden="true"]')).toBeTruthy();
  expect(status.textContent).toMatch(/Check details.*Jo <Lee>.*signing time unknown.*self-signed/);
  const disclosure = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
  const details = container.querySelector("fieldset")!;
  expect(details.closest("[hidden]")).toBeTruthy();
  disclosure.click();
  expect(disclosure.getAttribute("aria-expanded")).toBe("true");
  expect(details.closest("[hidden]")).toBeNull();
  expect(details.textContent).toMatch(/Buyer.*ABCD/);
  disclosure.click();
  expect(disclosure.getAttribute("aria-expanded")).toBe("false");
});

it("Trust uses the displayed fingerprint even if the check entry changes", () => {
  const container = document.createElement("div");
  const entry = { ...signer, certificateFingerprintSha256: "AAA" };
  const trusted: string[] = [];
  renderReportBanner({
    container, result: { ...result, signatures: [entry] },
    onTrustCertificate: certificate => trusted.push(certificate.certificateFingerprintSha256),
  });
  entry.certificateFingerprintSha256 = "BBB";
  expect(container.querySelector("fieldset p")!.textContent).toBe("SHA-256 AAA");
  [...container.querySelectorAll("button")].find(button => button.textContent === "Trust this certificate")!.click();
  expect(trusted).toEqual(["AAA"]);
});

it("an unreadable signing date keeps the red revocation banner visible", () => {
  const container = document.createElement("div");
  const revoked = { ...signer, validity: "revoked", signedAtIso: "unreadable" } as const;
  renderReportBanner({ container, result: { ...result, signatures: [revoked] } });
  const status = container.querySelector('[role="status"]')!;
  expect(status.getAttribute("data-colour-token")).toBe("report-invalid");
  expect(status.textContent).toMatch(/Invalid.*signing time unknown.*revoked/);
});

it.each([
  ["now", "Check at signing time", "signing-time"],
  ["signing-time", "Check as of today", "now"],
] as const)("actions work when checking at %s and stop on destroy", (verificationTimeMode, label, next) => {
  const container = document.createElement("div");
  const calls: unknown[] = [];
  const banner = renderReportBanner({
    container, result: { ...result, verificationTimeMode },
    onToggleVerificationTime: mode => calls.push(mode),
    onTrustCertificate: entry => calls.push(["trust", entry]),
    onCompareRevision: entry => calls.push(["compare", entry]),
    onSaveReportPdf: () => calls.push("save"),
  });
  const controls = [...container.querySelectorAll("button")];
  for (const text of ["Signature details", label, "Trust this certificate", "Compare signed version", "Save report"]) {
    for (const button of controls) if (button.textContent === text) button.click();
  }
  expect(calls).toEqual([next, ["trust", signer], ["compare", signer], ["compare", result.signatures[1]], "save"]);
  banner.destroy();
  expect(container.childElementCount).toBe(0);
  controls.forEach(control => control.click());
  expect(calls).toHaveLength(5);
});
