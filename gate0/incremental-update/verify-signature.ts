import * as asn1js from "asn1js";
import * as pkijs from "pkijs";

export class SignatureEnvelopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureEnvelopeError";
  }
}

export interface SignatureEnvelope {
  byteRange: [number, number, number, number];
  signedBytes: Uint8Array;
  cmsDer: Uint8Array;
}

export interface SignatureVerificationResult {
  valid: boolean;
  digestHex: string;
  signedByteLength: number;
  reason?: string;
}

const BYTE_RANGE_PATTERN = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/;
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

export function extractSignatureEnvelope(pdfBytes: Uint8Array): SignatureEnvelope {
  const pdfText = new TextDecoder("latin1").decode(pdfBytes);
  const match = BYTE_RANGE_PATTERN.exec(pdfText);
  if (!match) throw new SignatureEnvelopeError("PDF signature is missing a valid /ByteRange array.");

  const byteRange: [number, number, number, number] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  ];
  const [startOne, lengthOne, startTwo, lengthTwo] = byteRange;
  if (startOne !== 0 || lengthOne <= 0 || startTwo <= lengthOne + 2 || lengthTwo <= 0 || startTwo + lengthTwo > pdfBytes.byteLength) {
    throw new SignatureEnvelopeError(`PDF /ByteRange [${byteRange.join(" ")}] is out of bounds for ${pdfBytes.byteLength} bytes.`);
  }
  if (pdfBytes[lengthOne] !== 0x3c || pdfBytes[startTwo - 1] !== 0x3e) {
    throw new SignatureEnvelopeError("PDF /Contents hex delimiters do not align with /ByteRange gap.");
  }

  const rawHex = pdfText.slice(lengthOne + 1, startTwo - 1).replace(/\s+/g, "");
  if (rawHex.length === 0 || rawHex.length % 2 !== 0 || !HEX_PATTERN.test(rawHex)) {
    throw new SignatureEnvelopeError("PDF /Contents does not contain valid hexadecimal CMS bytes.");
  }

  const signedBytes = new Uint8Array(
    Buffer.concat([pdfBytes.subarray(0, lengthOne), pdfBytes.subarray(startTwo, startTwo + lengthTwo)]),
  );
  return { byteRange, signedBytes, cmsDer: new Uint8Array(Buffer.from(rawHex, "hex")) };
}

export async function verifyDetachedCmsSignature(options: {
  pdfBytes: Uint8Array;
  trustedCertificateDer: Uint8Array;
}): Promise<SignatureVerificationResult> {
  const { signedBytes, cmsDer } = extractSignatureEnvelope(options.pdfBytes);
  const signedCopy = signedBytes.slice();
  const digestHex = Buffer.from(await globalThis.crypto.subtle.digest("SHA-256", signedCopy)).toString("hex");
  const signedByteLength = signedBytes.byteLength;

  const asn1 = asn1js.fromBER(cmsDer.slice().buffer);
  if (asn1.offset === -1) {
    return { valid: false, digestHex, signedByteLength, reason: "CMS payload is not valid ASN.1 DER." };
  }

  try {
    const contentInfo = new pkijs.ContentInfo({ schema: asn1.result });
    if (contentInfo.contentType !== pkijs.ContentInfo.SIGNED_DATA) {
      return { valid: false, digestHex, signedByteLength, reason: `Unexpected CMS content type: ${contentInfo.contentType}` };
    }
    const signedData = new pkijs.SignedData({ schema: contentInfo.content });
    const trustedCertificate = pkijs.Certificate.fromBER(options.trustedCertificateDer.slice());
    const cryptoEngine = new pkijs.CryptoEngine({ name: "nodeWebCrypto", crypto: globalThis.crypto });
    const verification = await signedData.verify(
      { signer: 0, data: signedCopy.buffer, trustedCerts: [trustedCertificate], checkChain: true, extendedMode: true },
      cryptoEngine,
    );
    if (verification.signatureVerified === true && verification.signerCertificateVerified === true) {
      return { valid: true, digestHex, signedByteLength };
    }
    return { valid: false, digestHex, signedByteLength, reason: verification.message || "CMS signature verification failed." };
  } catch (error) {
    return { valid: false, digestHex, signedByteLength, reason: error instanceof Error ? error.message : String(error) };
  }
}
