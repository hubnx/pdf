import { expect, test } from "vitest";
import { EmptySignatureError, signatureInkHex } from "./draw.ts";
import {
  buildTypedSignatureSpec,
  detectSignatureScript,
  handwritingFonts,
  InvalidSignatureFontError,
  type SignatureScript,
} from "./type.ts";

const directions: Record<SignatureScript, "ltr" | "rtl"> = {
  latin: "ltr",
  chinese: "ltr",
  japanese: "ltr",
  korean: "ltr",
  arabic: "rtl",
  hebrew: "rtl",
  indic: "ltr",
};

test("all seven plan scripts have registered handwriting fonts with correct text direction", () => {
  for (const [script, direction] of Object.entries(directions)) {
    const fonts = handwritingFonts.filter(font => font.script === script);
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) {
      expect(font.direction).toBe(direction);
      expect(font.cssFontFamily).toContain(font.displayName);
      expect(font.id).not.toBe("");
    }
  }
  expect(new Set(handwritingFonts.map(font => font.id)).size).toBe(handwritingFonts.length);
});

test.each([
  ["Léa Martin", "latin"],
  ["李明", "chinese"],
  ["李龍", "chinese"],
  ["山田さくら", "japanese"],
  ["ユキ", "japanese"],
  ["김민수", "korean"],
  ["ليلى", "arabic"],
  ["נועה", "hebrew"],
  ["आशा", "indic"],
  ["রিয়া", "indic"],
  ["குமார்", "indic"],
  ["రవి", "indic"],
  ["ರವಿ", "indic"],
  ["മീര", "indic"],
  ["મીરા", "indic"],
  ["ਸਿਮਰਨ", "indic"],
  ["ରବି", "indic"],
] as const)("script detection picks the matching script for %s", (text, script) => {
  expect(detectSignatureScript(text)).toBe(script);
  const spec = buildTypedSignatureSpec({ text, inkColour: "blue" });
  expect(spec).toMatchObject({
    text, script, direction: directions[script], font: { script },
    inkColour: "blue", inkHex: signatureInkHex.blue,
  });
});

test("a signer can choose Japanese for a name written only in Han characters", () => {
  const spec = buildTypedSignatureSpec({ text: "山田太郎", script: "japanese", inkColour: "red" });
  expect(spec.font.script).toBe("japanese");
});

test("the chosen font must exist and match the signature script", () => {
  const options = { text: "Ada", inkColour: "black" } as const;
  const font = handwritingFonts.filter(candidate => candidate.script === "latin")[1]!;
  expect(buildTypedSignatureSpec({ ...options, fontId: font.id }).font).toBe(font);
  for (const fontId of ["missing", handwritingFonts.find(candidate => candidate.script === "arabic")!.id]) {
    expect(() => buildTypedSignatureSpec({ ...options, fontId })).toThrow(InvalidSignatureFontError);
  }
});

test.each(["", " \n\t　", "\u200b \u200f"])("blank typed signatures fail loudly (%j)", text => {
  expect(() => buildTypedSignatureSpec({ text, inkColour: "black" })).toThrow(EmptySignatureError);
});
