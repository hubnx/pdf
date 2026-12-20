import { AnnotationEditorType, getDocument, version as pdfjsVersion } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createSignedFormPdf } from "./signed-pdf-fixture.ts";
import { createTestSigningIdentity } from "./test-certificate.ts";
import { verifyDetachedCmsSignature } from "./verify-signature.ts";

export interface IncrementalUpdateProofResult {
  pdfjsVersion: string;
  originalByteLength: number;
  savedByteLength: number;
  prefixPreserved: boolean;
  secondEofPresent: boolean;
  formFieldSaved: boolean;
  markSaved: boolean;
  signatureValidBefore: boolean;
  signatureValidAfter: boolean;
  digestHexBefore: string;
  digestHexAfter: string;
}

const FORM_FIELD_NAME = "ApplicantName";
const FILLED_FIELD_VALUE = "Ada Lovelace";
const ADDED_MARK_TEXT = "Reviewed Gate 0";

async function openPdf(pdfBytes: Uint8Array) {
  // pdf.js may detach the input buffer when transferring to its worker, so pass a copy.
  const options = { data: pdfBytes.slice(), useSystemFonts: true, isEvalSupported: false };
  return getDocument(options).promise;
}

// Proves plan decision 3: "pdf.js ... saves changes as additions so earlier signatures stay valid."
export async function runIncrementalUpdateProof(): Promise<IncrementalUpdateProofResult> {
  const identity = await createTestSigningIdentity();
  const { pdfBytes: originalBytes } = await createSignedFormPdf({ identity, fieldName: FORM_FIELD_NAME });
  const before = await verifyDetachedCmsSignature({ pdfBytes: originalBytes, trustedCertificateDer: identity.certificateDer });

  const document = await openPdf(originalBytes);
  let savedBytes: Uint8Array;
  try {
    const annotations = await (await document.getPage(1)).getAnnotations();
    const textField = annotations.find(item => item.subtype === "Widget" && item.fieldName === FORM_FIELD_NAME);
    if (!textField) throw new Error(`Form field "${FORM_FIELD_NAME}" was not found by pdf.js.`);

    document.annotationStorage.setValue(textField.id, { value: FILLED_FIELD_VALUE });
    document.annotationStorage.setValue("pdfjs_internal_editor_0", {
      annotationType: AnnotationEditorType.FREETEXT,
      color: [0, 0, 0],
      fontSize: 12,
      value: ADDED_MARK_TEXT,
      pageIndex: 0,
      rect: [72, 520, 260, 550],
      rotation: 0,
    });
    savedBytes = await document.saveDocument();
  } finally {
    await document.loadingTask.destroy();
  }

  const prefixPreserved =
    savedBytes.byteLength >= originalBytes.byteLength &&
    Buffer.compare(savedBytes.subarray(0, originalBytes.byteLength), originalBytes) === 0;
  const secondEofPresent = new TextDecoder("latin1").decode(savedBytes.subarray(originalBytes.byteLength)).includes("%%EOF");
  const after = await verifyDetachedCmsSignature({ pdfBytes: savedBytes, trustedCertificateDer: identity.certificateDer });

  const reopened = await openPdf(savedBytes);
  let formFieldSaved = false;
  let markSaved = false;
  try {
    const annotations = await (await reopened.getPage(1)).getAnnotations();
    formFieldSaved = annotations.some(
      item => item.subtype === "Widget" && item.fieldName === FORM_FIELD_NAME && item.fieldValue === FILLED_FIELD_VALUE,
    );
    markSaved = annotations.some(item => item.subtype === "FreeText" && item.contentsObj?.str === ADDED_MARK_TEXT);
  } finally {
    await reopened.loadingTask.destroy();
  }

  return {
    pdfjsVersion,
    originalByteLength: originalBytes.byteLength,
    savedByteLength: savedBytes.byteLength,
    prefixPreserved,
    secondEofPresent,
    formFieldSaved,
    markSaved,
    signatureValidBefore: before.valid,
    signatureValidAfter: after.valid,
    digestHexBefore: before.digestHex,
    digestHexAfter: after.digestHex,
  };
}
