import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import type { TestSigningIdentity } from "./test-certificate.ts";

const BYTE_RANGE_PLACEHOLDER = "/ByteRange [0 0000000000 0000000000 0000000000]";
const SIGNATURE_HEX_LENGTH = 8192;
const CONTENTS_PLACEHOLDER = `/Contents <${"0".repeat(SIGNATURE_HEX_LENGTH)}>`;

export interface SignedFormPdf {
  pdfBytes: Uint8Array;
  byteRange: [number, number, number, number];
  signatureHexLength: number;
}

const encodeAscii = (text: string): Uint8Array => new TextEncoder().encode(text);

function buildUnsignedFormPdf(fieldName: string): Uint8Array {
  const escaped = fieldName.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm 6 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Helv 7 0 R >> >> /Annots [4 0 R 5 0 R] >>",
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${escaped}) /V () /Rect [72 680 300 710] /DA (/Helv 12 Tf 0 g) /P 3 0 R >>`,
    "<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /V 8 0 R /Rect [72 600 300 650] /F 132 /P 3 0 R >>",
    "<< /Fields [4 0 R 5 0 R] /SigFlags 3 /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv 7 0 R >> >> >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached ${BYTE_RANGE_PLACEHOLDER} ${CONTENTS_PLACEHOLDER} >>`,
  ];

  const chunks = ["%PDF-1.7\n"];
  const offsets: number[] = [];
  let cursor = chunks[0]!.length;
  for (const [index, body] of objects.entries()) {
    offsets.push(cursor);
    const entry = `${index + 1} 0 obj\n${body}\nendobj\n`;
    chunks.push(entry);
    cursor += entry.length;
  }

  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) chunks.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  chunks.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`);
  return encodeAscii(chunks.join(""));
}

async function signDetachedCms(signedBytes: Uint8Array, identity: TestSigningIdentity): Promise<Uint8Array> {
  const cryptoEngine = new pkijs.CryptoEngine({ name: "nodeWebCrypto", crypto: globalThis.crypto });
  const certificate = pkijs.Certificate.fromBER(identity.certificateDer.slice());
  const signedCopy = signedBytes.slice();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", signedCopy);
  const signedData = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: pkijs.ContentInfo.DATA }),
    certificates: [certificate],
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: certificate.issuer, serialNumber: certificate.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pkijs.Attribute({ type: "1.2.840.113549.1.9.3", values: [new asn1js.ObjectIdentifier({ value: pkijs.ContentInfo.DATA })] }),
            new pkijs.Attribute({ type: "1.2.840.113549.1.9.4", values: [new asn1js.OctetString({ valueHex: digest })] }),
          ],
        }),
      }),
    ],
  });

  await signedData.sign(identity.privateKey, 0, "SHA-256", signedCopy, cryptoEngine);
  const contentInfo = new pkijs.ContentInfo({ contentType: pkijs.ContentInfo.SIGNED_DATA, content: signedData.toSchema(true) });
  return new Uint8Array(contentInfo.toSchema().toBER(false));
}

export async function createSignedFormPdf(options: {
  identity: TestSigningIdentity;
  fieldName: string;
}): Promise<SignedFormPdf> {
  const pdfBytes = buildUnsignedFormPdf(options.fieldName);
  const pdfText = new TextDecoder("latin1").decode(pdfBytes);
  const byteRangeIndex = pdfText.indexOf(BYTE_RANGE_PLACEHOLDER);
  const contentsStart = pdfText.indexOf(CONTENTS_PLACEHOLDER) + "/Contents ".length;
  const contentsEnd = contentsStart + SIGNATURE_HEX_LENGTH + 2;
  const byteRange: [number, number, number, number] = [0, contentsStart, contentsEnd, pdfBytes.length - contentsEnd];

  // Space-pad inside the brackets so patching /ByteRange never shifts xref or /Contents offsets.
  const prefix = `/ByteRange [${byteRange.join(" ")}`;
  const paddingLength = BYTE_RANGE_PLACEHOLDER.length - prefix.length - 1;
  if (paddingLength < 0) throw new Error("ByteRange entry exceeds fixed placeholder width.");
  pdfBytes.set(encodeAscii(`${prefix}${" ".repeat(paddingLength)}]`), byteRangeIndex);

  const signedBytes = new Uint8Array(
    Buffer.concat([pdfBytes.subarray(0, byteRange[1]), pdfBytes.subarray(byteRange[2], byteRange[2] + byteRange[3])]),
  );

  const cmsHex = Buffer.from(await signDetachedCms(signedBytes, options.identity)).toString("hex").toUpperCase();
  if (cmsHex.length > SIGNATURE_HEX_LENGTH) throw new Error(`CMS signature (${cmsHex.length} hex chars) exceeds placeholder width.`);
  pdfBytes.set(encodeAscii(cmsHex.padEnd(SIGNATURE_HEX_LENGTH, "0")), contentsStart + 1);
  return { pdfBytes, byteRange, signatureHexLength: SIGNATURE_HEX_LENGTH };
}
