// ISO 32000 requires the %PDF- header within the first 1024 bytes.
export const PDF_HEADER_SCAN_BYTES = 1024;

export function hasPdfHeader(bytes: Uint8Array): boolean {
  return String.fromCharCode(...bytes.subarray(0, PDF_HEADER_SCAN_BYTES)).includes("%PDF-");
}
