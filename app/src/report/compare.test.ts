import { expect, it } from "vitest";
import { buildRevisionComparison } from "./compare.ts";

const revision = { signatureFieldName: "Buyer", signedRevisionBytes: 100, currentDocumentBytes: 120 };
const fill = { kind: "form-field-filled", pageNumber: 1, allowedBySignature: true, description: "Name" } as const;

it("allowed form fills separate from disallowed modifications with exact counts", () => {
  const comment = { ...fill, kind: "annotation-added", allowedBySignature: false } as const;
  const report = buildRevisionComparison({ ...revision, changes: [fill, comment] });
  expect(report.allowedChanges).toEqual([fill]);
  expect(report.disallowedChanges).toEqual([comment]);
  expect(report.hasDisallowedChanges).toBe(true);
  expect(report.summaryLine).toBe("Changes since signing: 1 allowed, 1 disallowed.");
});

it.each(["page-content-modified", "page-added-or-removed", "document-structure-altered"] as const)(
  "%s can never be allowed by the caller", kind => {
    const report = buildRevisionComparison({ ...revision, changes: [{ ...fill, kind }] });
    expect(report.allowedChanges).toEqual([]);
    expect(report.disallowedChanges).toEqual([{ ...fill, kind, allowedBySignature: false }]);
  });

it.each([[-1, 100], [100, -1], [100, 99]])("the revision (%i bytes) must fit in %i bytes", (signed, current) => {
  expect(() => buildRevisionComparison({ ...revision, signedRevisionBytes: signed,
    currentDocumentBytes: current, changes: [] })).toThrow(RangeError);
});
