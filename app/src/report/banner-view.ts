import { isCertificateTrusted, reportWords as words, summarizeVerificationResult } from "./summary.ts";
import type { ReportStatusBadge } from "./summary.ts";
import type { DocumentVerificationResult, SignatureCheckEntry, VerificationTimeMode } from "./types.ts";

const paths = {
  "check-circle": "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7",
  "alert-triangle": "M12 2 1 21h22ZM12 9v5m0 3v1",
  "x-circle": "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 8l8 8m0-8-8 8",
};

function showBadge(target: HTMLElement, badge: ReportStatusBadge) {
  target.dataset.severity = badge.severity;
  target.dataset.colourToken = badge.colourToken;
  target.style.color = `var(--hubnx-${badge.colourToken}-text)`;
  target.style.backgroundColor = `var(--hubnx-${badge.colourToken}-background)`;
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.dataset.icon = badge.iconName;
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.style.cssText = "width:1.25em;height:1.25em;vertical-align:middle;fill:none;stroke:currentColor;stroke-width:2";
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", paths[badge.iconName]);
  icon.append(path);
  const label = document.createElement("strong");
  label.textContent = badge.wordLabel;
  target.append(icon, " ", label, " ");
}

export function renderReportBanner(options: {
  container: HTMLElement;
  result: DocumentVerificationResult;
  onToggleVerificationTime?: (mode: VerificationTimeMode) => void;
  onTrustCertificate?: (entry: SignatureCheckEntry) => void;
  onCompareRevision?: (entry: SignatureCheckEntry) => void;
  onSaveReportPdf?: () => void;
}): { destroy(): void } {
  const { result, onToggleVerificationTime, onTrustCertificate, onCompareRevision } = options;
  const summary = summarizeVerificationResult(result);
  const listeners = new AbortController();
  function button(label: string, action?: () => void) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    control.disabled = !action;
    if (action) control.addEventListener("click", () => action(), { signal: listeners.signal });
    return control;
  }

  const banner = document.createElement("div");
  banner.style.overflowWrap = "anywhere";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  showBadge(status, summary.badge);
  status.append(summary.firstLine);
  banner.append(status);

  const details = document.createElement("div");
  details.hidden = true;
  const disclosure = button(words.details, () => {
    details.hidden = !details.hidden;
    disclosure.setAttribute("aria-expanded", String(!details.hidden));
  });
  disclosure.setAttribute("aria-expanded", "false");
  summary.entries.forEach((item, index) => {
    const entry = result.signatures[index]!;
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    showBadge(legend, item.badge);
    legend.append(item.fieldName, " · ", item.headline);
    const displayed = Object.freeze({ ...entry });
    const fingerprint = document.createElement("p");
    fingerprint.textContent = `SHA-256 ${displayed.certificateFingerprintSha256}`;
    group.append(legend, item.details.join(" "), fingerprint);
    if (!isCertificateTrusted(displayed)) group.append(button(words.trust, onTrustCertificate?.bind(null, displayed)));
    group.append(button(words.compare, onCompareRevision?.bind(null, entry)));
    details.append(group);
  });
  if (summary.entries.length) banner.append(disclosure, details);
  const nextMode = result.verificationTimeMode === "now" ? "signing-time" : "now";
  const label = nextMode === "now" ? words.now : words.signingTime;
  banner.append(button(label, onToggleVerificationTime?.bind(null, nextMode)));
  banner.append(button(words.save, options.onSaveReportPdf));
  options.container.append(banner);
  return { destroy() { listeners.abort(); banner.remove(); } };
}
