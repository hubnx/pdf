import { zlibSync } from "fflate";

export class InvalidImageBufferError extends Error {
  constructor() {
    super("Provide a positive image size and four bytes per pixel.");
    this.name = "InvalidImageBufferError";
  }
}

export class InvalidPngHeaderError extends Error {
  constructor() {
    super("The PNG header is missing or damaged.");
    this.name = "InvalidPngHeaderError";
  }
}

const pngSignature = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const headerLength = 13;
const chunkOverhead = 12; // Length, type and checksum are four bytes each.
export const pngHeaderByteLength = pngSignature.length + chunkOverhead + headerLength;
const chunkTypeEncoder = new TextEncoder();

function validDimension(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= 0x7fffffff;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return value;
});

function crc32(bytes: Uint8Array): number {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum = (checksum >>> 8) ^ crcTable[(checksum ^ byte) & 0xff]!;
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

export function encodeRgbaToPng({ width, height, pixels }: {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}): Uint8Array {
  const rowBytes = width * 4;
  if (!validDimension(width) || !validDimension(height) || pixels.byteLength !== rowBytes * height) {
    throw new InvalidImageBufferError();
  }

  const header = new Uint8Array(headerLength);
  const fields = new DataView(header.buffer);
  fields.setUint32(0, width);
  fields.setUint32(4, height);
  header[8] = 8;
  header[9] = 6; // Truecolour with alpha, no palette.

  const scanlines = new Uint8Array((rowBytes + 1) * height);
  for (let row = 0; row < height; row++) {
    // Leave each row's filter byte zero for unmodified RGBA.
    const start = row * rowBytes;
    scanlines.set(pixels.subarray(start, start + rowBytes), row * (rowBytes + 1) + 1);
  }
  const compressed = zlibSync(scanlines);
  const png = new Uint8Array(pngSignature.length + 3 * chunkOverhead + header.length + compressed.length);
  const view = new DataView(png.buffer);
  png.set(pngSignature);
  let offset = pngSignature.length;

  function writeChunk(type: string, data: Uint8Array) {
    view.setUint32(offset, data.length);
    const typeStart = offset + 4;
    const checksumStart = typeStart + 4 + data.length;
    png.set(chunkTypeEncoder.encode(type), typeStart);
    png.set(data, typeStart + 4);
    view.setUint32(checksumStart, crc32(png.subarray(typeStart, checksumStart)));
    offset = checksumStart + 4;
  }

  writeChunk("IHDR", header);
  writeChunk("IDAT", compressed);
  writeChunk("IEND", new Uint8Array());
  return png;
}

const bitDepthsByColourType: Record<number, readonly number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

export function decodePngHeader(pngBytes: Uint8Array) {
  if (pngBytes.length < pngHeaderByteLength ||
      !pngSignature.every((byte, index) => pngBytes[index] === byte)) {
    throw new InvalidPngHeaderError();
  }

  const chunk = pngBytes.subarray(pngSignature.length);
  const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  const checksumStart = 8 + headerLength;
  if (view.getUint32(0) !== headerLength ||
      String.fromCharCode(...chunk.subarray(4, 8)) !== "IHDR" ||
      crc32(chunk.subarray(4, checksumStart)) !== view.getUint32(checksumStart)) {
    throw new InvalidPngHeaderError();
  }

  const width = view.getUint32(8);
  const height = view.getUint32(12);
  const bitDepth = view.getUint8(16);
  const colourType = view.getUint8(17);
  const compression = view.getUint8(18);
  const filter = view.getUint8(19);
  const interlace = view.getUint8(20);
  if (!validDimension(width) || !validDimension(height) ||
      !bitDepthsByColourType[colourType]?.includes(bitDepth) ||
      compression !== 0 || filter !== 0 || interlace > 1) {
    throw new InvalidPngHeaderError();
  }

  return { width, height, bitDepth, colourType, hasAlphaChannel: colourType === 4 || colourType === 6 };
}
