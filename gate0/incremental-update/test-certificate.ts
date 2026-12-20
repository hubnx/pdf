import "reflect-metadata";
import * as x509 from "@peculiar/x509";

export interface TestSigningIdentity {
  certificateDer: Uint8Array;
  certificate: x509.X509Certificate;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export async function createTestSigningIdentity(): Promise<TestSigningIdentity> {
  const algorithm = {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  };
  const keys = await globalThis.crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]);
  const notBefore = new Date();
  const certificate = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: "01",
    name: "CN=hubnx PDF Gate 0 Test Signer",
    notBefore,
    notAfter: new Date(notBefore.getTime() + ONE_YEAR_MS),
    signingAlgorithm: algorithm,
    keys,
    // Self-signed test certificate acts as its own trust anchor for chain validation.
    extensions: [
      new x509.BasicConstraintsExtension(true, undefined, true),
      new x509.KeyUsagesExtension(
        x509.KeyUsageFlags.digitalSignature | x509.KeyUsageFlags.nonRepudiation | x509.KeyUsageFlags.keyCertSign,
        true,
      ),
    ],
  }, globalThis.crypto);
  return {
    certificateDer: new Uint8Array(certificate.rawData),
    certificate,
    privateKey: keys.privateKey,
    publicKey: keys.publicKey,
  };
}
