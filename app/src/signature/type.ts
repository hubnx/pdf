import { EmptySignatureError, signatureInkHex, type SignatureInkColour } from "./draw.ts";

export type SignatureScript = "latin" | "chinese" | "japanese" | "korean" | "arabic" | "hebrew" | "indic";

export interface HandwritingFontSpec {
  id: string;
  displayName: string;
  script: SignatureScript;
  direction: "ltr" | "rtl";
  cssFontFamily: string;
}

function handwritingFont(script: SignatureScript, id: string, displayName: string): HandwritingFontSpec {
  return {
    id,
    displayName,
    script,
    direction: script === "arabic" || script === "hebrew" ? "rtl" : "ltr",
    cssFontFamily: '"' + displayName + '", cursive',
  };
}

export const handwritingFonts: readonly HandwritingFontSpec[] = [
  handwritingFont("latin", "caveat", "Caveat"),
  handwritingFont("latin", "dancing-script", "Dancing Script"),
  handwritingFont("chinese", "ma-shan-zheng", "Ma Shan Zheng"),
  handwritingFont("japanese", "yomogi", "Yomogi"),
  handwritingFont("korean", "nanum-pen-script", "Nanum Pen Script"),
  handwritingFont("arabic", "aref-ruqaa", "Aref Ruqaa"),
  handwritingFont("hebrew", "gveret-levin", "Gveret Levin"),
  handwritingFont("indic", "kalam", "Kalam"),
];

const indicScripts = [
  /\p{Script=Devanagari}/u,
  /\p{Script=Bengali}/u,
  /\p{Script=Tamil}/u,
  /\p{Script=Telugu}/u,
  /\p{Script=Kannada}/u,
  /\p{Script=Malayalam}/u,
  /\p{Script=Gujarati}/u,
  /\p{Script=Gurmukhi}/u,
  /\p{Script=Oriya}/u,
];

export function detectSignatureScript(text: string): SignatureScript {
  if (indicScripts.some(script => script.test(text))) return "indic";
  if (/\p{Script=Arabic}/u.test(text)) return "arabic";
  if (/\p{Script=Hebrew}/u.test(text)) return "hebrew";
  // Kana and Hangul disambiguate names that also contain Han characters.
  if (/\p{Script=Hangul}/u.test(text)) return "korean";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "japanese";
  if (/\p{Script=Han}/u.test(text)) return "chinese";
  return "latin";
}

export class InvalidSignatureFontError extends Error {
  constructor() {
    super("Choose a handwriting font for this script.");
    this.name = "InvalidSignatureFontError";
  }
}

export function isBlankText(text: string): boolean {
  return !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(text);
}

export function buildTypedSignatureSpec(options: {
  text: string;
  inkColour: SignatureInkColour;
  script?: SignatureScript;
  fontId?: string;
}) {
  const { text, inkColour, fontId } = options;
  if (isBlankText(text)) throw new EmptySignatureError();

  const script = options.script ?? detectSignatureScript(text);
  const font = handwritingFonts.find(candidate =>
    candidate.script === script && (fontId === undefined || candidate.id === fontId)
  );
  if (!font) throw new InvalidSignatureFontError();

  return {
    text,
    script,
    direction: font.direction,
    font,
    inkColour,
    inkHex: signatureInkHex[inkColour],
  };
}
