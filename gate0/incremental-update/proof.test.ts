import { describe, expect, it } from "vitest";
import { runIncrementalUpdateProof } from "./proof.ts";
import { createSignedFormPdf } from "./signed-pdf-fixture.ts";
import { createTestSigningIdentity } from "./test-certificate.ts";
import { extractSignatureEnvelope, SignatureEnvelopeError, verifyDetachedCmsSignature } from "./verify-signature.ts";

describe("Gate 0 incremental update proof", () => {
  it("Rule: signed fixture verifies before modification", async () => {
    const identity = await createTestSigningIdentity();
    const { pdfBytes } = await createSignedFormPdf({ identity, fieldName: "SignerNote" });
    const verification = await verifyDetachedCmsSignature({ pdfBytes, trustedCertificateDer: identity.certificateDer });

    expect(verification.valid).toBe(true);
    expect(verification.digestHex).toMatch(/^[0-9a-f]{64}$/);
    expect(verification.signedByteLength).toBeGreaterThan(0);
  });

  it("Rule: tampering inside ByteRange is refused", async () => {
    const identity = await createTestSigningIdentity();
    const { pdfBytes, byteRange } = await createSignedFormPdf({ identity, fieldName: "SignerNote" });
    const tampered = pdfBytes.slice();
    const offset = Math.min(20, byteRange[1] - 1);
    tampered[offset] = (tampered[offset]! ^ 0xff) & 0xff;

    const verification = await verifyDetachedCmsSignature({ pdfBytes: tampered, trustedCertificateDer: identity.certificateDer });
    expect(verification.valid).toBe(false);
    expect(verification.reason).toBeTruthy();
  });

  it("Rule: malformed ByteRange or Contents fails loudly", () => {
    expect(() => extractSignatureEnvelope(new TextEncoder().encode("%PDF-1.7\n%%EOF\n"))).toThrowError(SignatureEnvelopeError);
    expect(() =>
      extractSignatureEnvelope(new TextEncoder().encode("%PDF-1.7\n<< /ByteRange [0 10 9999 50] /Contents <00> >>\n%%EOF\n")),
    ).toThrowError(SignatureEnvelopeError);
  });

  it("Rule: malformed CMS payload or untrusted certificate is refused", async () => {
    const signer = await createTestSigningIdentity();
    const other = await createTestSigningIdentity();
    const { pdfBytes, byteRange } = await createSignedFormPdf({ identity: signer, fieldName: "SignerNote" });

    const untrusted = await verifyDetachedCmsSignature({ pdfBytes, trustedCertificateDer: other.certificateDer });
    expect(untrusted.valid).toBe(false);
    expect(untrusted.reason).toBeTruthy();

    const corruptedCms = pdfBytes.slice();
    corruptedCms.set(new TextEncoder().encode("DEAD"), byteRange[1] + 1);
    const malformed = await verifyDetachedCmsSignature({ pdfBytes: corruptedCms, trustedCertificateDer: signer.certificateDer });
    expect(malformed.valid).toBe(false);
    expect(malformed.reason).toBeTruthy();
  });

  it("Rule: pdf.js incremental save preserves the signed revision", async () => {
    const result = await runIncrementalUpdateProof();

    expect(result.prefixPreserved).toBe(true);
    expect(result.secondEofPresent).toBe(true);
    expect(result.formFieldSaved).toBe(true);
    expect(result.markSaved).toBe(true);
    expect(result.signatureValidBefore).toBe(true);
    expect(result.signatureValidAfter).toBe(true);
    expect(result.digestHexAfter).toBe(result.digestHexBefore);
    expect(result.savedByteLength).toBeGreaterThan(result.originalByteLength);
  });
});
