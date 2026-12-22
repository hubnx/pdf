import { expect, test } from "vitest";
import { detectSignatureScript, handwritingFonts, handwritingFontsFor, isBlankText, type SignatureScript } from "./type.ts";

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
  const fonts = handwritingFontsFor(text);
  expect(fonts[0]).toMatchObject({ script, direction: directions[script] });
});

test("a name in Han characters alone can be signed in a Japanese hand too", () => {
  expect(handwritingFontsFor("山田太郎").map(({ script }) => script)).toEqual(["chinese", "japanese"]);
});

test.each(["", " \n\t　", "\u200b \u200f"])("a name with nothing to draw is blank (%j)", (text) => {
  expect(isBlankText(text)).toBe(true);
});
