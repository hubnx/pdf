import { crc32, inflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { rasterizeDrawnSignature } from "./draw.ts";
import {
  decodePngHeader,
  encodeRgbaToPng,
  InvalidImageBufferError,
  InvalidPngHeaderError,
} from "./png-export.ts";

test("exported PNG is valid 8-bit RGBA with clear background", () => {
  const image = rasterizeDrawnSignature({
    strokes: [{
      inkColour: "blue",
      baseWidthPixels: 3,
      points: [
        { x: 2, y: 1, pressure: 0.2, timestampMilliseconds: 0 },
        { x: 28, y: 12, pressure: 0.9, timestampMilliseconds: 50 },
      ],
    }],
  });
  const { width, height, pixels } = image;
  const png = encodeRgbaToPng(image);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(decodePngHeader(png)).toEqual({ width, height, bitDepth: 8, colourType: 6, hasAlphaChannel: true });

  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let offset = 8;
  for (const type of ["IHDR", "IDAT", "IEND"]) {
    const length = view.getUint32(offset);
    const end = offset + 8 + length;
    expect(String.fromCharCode(...png.subarray(offset + 4, offset + 8))).toBe(type);
    expect(view.getUint32(end)).toBe(crc32(png.subarray(offset + 4, end)));
    const data = png.subarray(offset + 8, end);
    if (type === "IHDR") {
      expect(length).toBe(13);
      expect(view.getUint32(offset + 8)).toBe(width);
      expect(view.getUint32(offset + 12)).toBe(height);
      expect([...data.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
    }
    if (type === "IDAT") {
      const rows = inflateSync(data);
      const stride = width * 4;
      expect(rows.length).toBe(height * (stride + 1));
      expect(rows[4]).toBe(0);
      for (let y = 0; y < height; y++) {
        const start = y * (stride + 1);
        expect(rows[start]).toBe(0);
        expect([...rows.subarray(start + 1, start + 1 + stride)])
          .toEqual([...pixels.subarray(y * stride, (y + 1) * stride)]);
      }
    }
    if (type === "IEND") expect(length).toBe(0);
    offset = end + 4;
  }
  expect(offset).toBe(png.length);
});

test("mismatched buffer length fails loudly", () => {
  expect(() => encodeRgbaToPng({ width: 2, height: 1, pixels: new Uint8ClampedArray(7) }))
    .toThrow(InvalidImageBufferError);
});

test.each([[0, 1], [1, 0], [-1, -1], [0.5, 2]])("invalid dimensions %i by %i fail loudly", (width, height) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  expect(() => encodeRgbaToPng({ width, height, pixels })).toThrow(InvalidImageBufferError);
});

function samplePng() {
  return encodeRgbaToPng({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) });
}

test("truncation, damaged magic, incorrect chunk length, type or checksum invalidate the header", () => {
  const png = samplePng();
  expect(() => decodePngHeader(png.subarray(0, 32))).toThrow(InvalidPngHeaderError);
  for (const index of [0, 11, 12, 19, 32]) {
    const damaged = png.slice();
    damaged[index] = damaged[index]! ^ 1;
    expect(() => decodePngHeader(damaged)).toThrow(InvalidPngHeaderError);
  }
});

test("a correct checksum cannot hide illegal header fields", () => {
  for (const index of [19, 23, 24, 25, 26, 27, 28]) {
    const png = samplePng();
    png[index] = index < 24 ? 0 : 7;
    new DataView(png.buffer).setUint32(29, crc32(png.subarray(12, 29)));
    expect(() => decodePngHeader(png)).toThrow(InvalidPngHeaderError);
  }
});

test("a header inside a larger buffer reports whether its colour type carries alpha", () => {
  const buffer = new Uint8Array(40);
  const header = buffer.subarray(7);
  header.set(samplePng().subarray(0, header.length));
  for (const colourType of [0, 2, 3, 4, 6]) {
    header[25] = colourType;
    new DataView(buffer.buffer, header.byteOffset).setUint32(29, crc32(header.subarray(12, 29)));
    expect(decodePngHeader(header).hasAlphaChannel).toBe([4, 6].includes(colourType));
  }
});
