export type RevisionChangeKind = "form-field-filled" | "annotation-added" | "page-content-modified"
  | "page-added-or-removed" | "document-structure-altered";

export interface RevisionChangeItem {
  kind: RevisionChangeKind;
  pageNumber: number | null;
  allowedBySignature: boolean;
  description: string;
}

interface Revision {
  signatureFieldName: string;
  signedRevisionBytes: number;
  currentDocumentBytes: number;
}

export interface RevisionComparisonReport extends Revision {
  hasDisallowedChanges: boolean;
  summaryLine: string;
  allowedChanges: readonly RevisionChangeItem[];
  disallowedChanges: readonly RevisionChangeItem[];
}

export function buildRevisionComparison({ changes, ...revision }: Revision & {
  changes: readonly RevisionChangeItem[];
}): RevisionComparisonReport {
  const { signedRevisionBytes, currentDocumentBytes } = revision;
  if (!Number.isSafeInteger(signedRevisionBytes) || !Number.isSafeInteger(currentDocumentBytes)
    || signedRevisionBytes < 0 || currentDocumentBytes < signedRevisionBytes) {
    throw new RangeError("The signed revision must fit within the current document.");
  }
  const allowedChanges: RevisionChangeItem[] = [];
  const disallowedChanges: RevisionChangeItem[] = [];
  for (const change of changes) {
    if (change.allowedBySignature && (change.kind === "form-field-filled" || change.kind === "annotation-added")) {
      allowedChanges.push({ ...change });
    } else {
      disallowedChanges.push({ ...change, allowedBySignature: false });
    }
  }
  return {
    ...revision, allowedChanges, disallowedChanges, hasDisallowedChanges: disallowedChanges.length > 0,
    summaryLine: `Changes since signing: ${allowedChanges.length} allowed, ${disallowedChanges.length} disallowed.`,
  };
}
