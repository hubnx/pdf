import { productName } from "../product.ts";
import type { RevisionComparisonReport } from "./compare.ts";
import { summarizeVerificationResult } from "./summary.ts";
import type { DocumentVerificationResult } from "./types.ts";

function wrap(text: string): string[] {
  const ascii = text.replace(/\s/g, " ").replace(/[’‘]/g, "'")
    .replace(/[^ -~]/gu, character => `[U+${character.codePointAt(0)!.toString(16).toUpperCase()}]`);
  const lines: string[] = [];
  for (let start = 0; start < ascii.length;) {
    // At 10 points these are the only ASCII glyphs wider than 7.8 points in Helvetica.
    let width = 0, end = start, space = -1;
    for (; end < ascii.length; end++) {
      if (ascii[end] === " ") space = end;
      width += /[@%MWm]/.test(ascii[end]!) ? 10.2 : 7.8;
      if (width > 540) break;
    }
    if (end < ascii.length && space > start) end = space;
    lines.push(ascii.slice(start, end));
    start = ascii[end] === " " ? end + 1 : end;
  }
  return lines;
}

function literal(text: string) {
  return `(${text.replace(/[()\\]/g, "\\$&")}) Tj`;
}

export function generateVerificationReportPdf({ result, comparison }: {
  result: DocumentVerificationResult; comparison?: RevisionComparisonReport;
}): Uint8Array {
  const summary = summarizeVerificationResult(result);
  const linesPerPage = 43; // Baselines from 720 to 48 in 16-point steps.
  const pages: string[][] = [];
  function section(...lines: string[]) {
    const wrapped = lines.flatMap(wrap);
    const page = pages.at(-1);
    if (page && page.length + 1 + wrapped.length <= linesPerPage) {
      page.push("", ...wrapped);
      return;
    }
    for (let start = 0; start < wrapped.length; start += linesPerPage) {
      pages.push(wrapped.slice(start, start + linesPerPage));
    }
  }
  section(`Document: ${result.documentTitle}`, `Checked: ${result.checkedAtIso} (${result.verificationTimeMode})`,
    summary.badge.wordLabel, summary.firstLine);
  result.signatures.forEach((entry, index) => {
    const { fieldName, badge, details } = summary.entries[index]!;
    section(`${fieldName} - ${badge.wordLabel}`,
      `Signer: ${entry.signerName}`, `Signed: ${entry.signedAtIso ?? "unknown"} | Legal level: ${entry.legalLevel}`,
      `Trust: ${entry.trust} | Validity: ${entry.validity}`, ...details, `SHA-256: ${entry.certificateFingerprintSha256}`);
  });
  if (comparison) {
    section(`Signed revision: ${comparison.signatureFieldName}`,
      `Signed: ${comparison.signedRevisionBytes} bytes | Current: ${comparison.currentDocumentBytes} bytes`,
      comparison.summaryLine);
    for (const change of [...comparison.disallowedChanges, ...comparison.allowedChanges]) {
      const page = change.pageNumber === null ? "" : ` on page ${change.pageNumber}`;
      const label = change.allowedBySignature ? "Allowed" : "Disallowed";
      section(`${label}${page}: ${change.description} (${change.kind.replaceAll("-", " ")})`);
    }
  }
  return writePdf(pages);
}

function writePdf(pages: string[][]) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  const children = pages.map((lines, index) => {
    const page = objects.length + 1;
    const heading = literal(`${productName} - Verification report    ${index + 1} / ${pages.length}`);
    const content = `BT 36 752 Td /F1 14 Tf ${heading}\n0 -32 Td /F1 10 Tf 16 TL\n${lines.map(literal).join("\nT* ")}\nET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /Contents ${page + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    return `${page} 0 R`;
  });
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${children.join(" ")}] /MediaBox [0 0 612 792]
/Resources << /Font << /F1 3 0 R >> >> >>`;

  // All text is ASCII, so string lengths are byte offsets.
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const start = pdf.length;
  const size = objects.length + 1;
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n${offsets.join("")}`;
  return new TextEncoder().encode(`${pdf}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}
