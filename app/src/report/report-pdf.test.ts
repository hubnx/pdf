import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { buildRevisionComparison } from "./compare.ts";
import { generateVerificationReportPdf } from "./report-pdf.ts";
import { summarizeVerificationResult } from "./summary.ts";
import type { DocumentVerificationResult } from "./types.ts";

const entry = {
  fieldName: "Buyer", signerName: "Ada Lee", certificateFingerprintSha256: "AB12".repeat(16),
  signedAtIso: "2026-05-14T11:15:00Z", hasVerifiedTimestamp: true, integrity: "unchanged",
  trust: "trusted-system", validity: "valid", legalLevel: "QES",
} as const;
const result: DocumentVerificationResult = {
  documentTitle: "Order", checkedAtIso: "2026-05-15T12:00:00Z", verificationTimeMode: "now", signatures: [entry],
};

/** The words on each page, as another app would read them. */
async function readPages(bytes: Uint8Array): Promise<string[]> {
  const task = getDocument({ data: new Uint8Array(bytes) });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let page = 1; page <= pdf.numPages; page++) {
    const { items } = await (await pdf.getPage(page)).getTextContent();
    pages.push(items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "")).join(""));
  }
  await task.destroy();
  return pages;
}

it("the PDF 1.4 report has exact cross references and readable verification facts", async () => {
  const comparison = buildRevisionComparison({
    signatureFieldName: entry.fieldName, signedRevisionBytes: 100, currentDocumentBytes: 110,
    changes: [{ kind: "form-field-filled", description: "Name entered", allowedBySignature: true, pageNumber: 2 }],
  });
  const bytes = generateVerificationReportPdf({ result, comparison });
  const pdf = new TextDecoder().decode(bytes);
  expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
  const start = Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)?.[1]);
  expect(pdf.slice(start)).toMatch(/^xref\n0 /);
  const rows = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)];
  expect(rows).toHaveLength(pdf.match(/^\d+ 0 obj$/gm)!.length);
  rows.forEach((row, index) => expect(pdf.startsWith(`${index + 1} 0 obj\n`, Number(row[1]))).toBe(true));

  const [firstPage] = await readPages(bytes);
  const text = firstPage!.replace(/\s+/g, " ");
  for (const fact of ["hubnx PDF", "Order", result.checkedAtIso, "now", "Ada Lee", "Valid",
    summarizeVerificationResult(result).firstLine, entry.signedAtIso, entry.trust, entry.certificateFingerprintSha256,
    comparison.summaryLine, "Allowed on page 2: Name entered"]) expect(text).toContain(fact);
});

it("literal delimiters survive extraction and long reports paginate without losing signatures", async () => {
  const signatures = Array.from({ length: 15 }, (_, index) => ({ ...entry, signerName: `A (B) \\ C ${index}` }));
  const bytes = generateVerificationReportPdf({ result: { ...result, documentTitle: "é" + "W".repeat(200), signatures } });
  const pages = await readPages(bytes);
  expect(pages.length).toBeGreaterThan(1);
  const text = pages.join(" ");
  for (const { signerName } of signatures) expect(text).toContain(`Signer: ${signerName}`);
  expect(text.replace(/\s/g, "")).toContain("[U+E9]" + "W".repeat(200));
});
