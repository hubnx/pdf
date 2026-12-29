export type SignatureScript = "latin" | "chinese" | "japanese" | "korean" | "arabic" | "hebrew" | "indic";

function handwritingFont<Id extends string>(script: SignatureScript, id: Id, displayName: string) {
  return {
    id,
    displayName,
    script,
    direction: script === "arabic" || script === "hebrew" ? "rtl" : "ltr",
    cssFontFamily: '"' + displayName + '", cursive',
  } as const;
}

export const handwritingFonts = [
  handwritingFont("latin", "caveat", "Caveat"),
  handwritingFont("latin", "dancing-script", "Dancing Script"),
  handwritingFont("chinese", "ma-shan-zheng", "Ma Shan Zheng"),
  handwritingFont("japanese", "yomogi", "Yomogi"),
  handwritingFont("korean", "nanum-pen-script", "Nanum Pen Script"),
  handwritingFont("arabic", "aref-ruqaa", "Aref Ruqaa"),
  handwritingFont("hebrew", "gveret-levin", "Gveret Levin"),
  handwritingFont("indic", "kalam", "Kalam"),
] as const;

export type HandwritingFontSpec = (typeof handwritingFonts)[number];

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

export function isBlankText(text: string): boolean {
  return !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(text);
}

/** The handwriting fonts that have the letters of a name. */
export function handwritingFontsFor(name: string): readonly HandwritingFontSpec[] {
  const script = detectSignatureScript(name);
  // A name in Han characters alone can be Chinese or Japanese.
  return handwritingFonts.filter((font) => font.script === script || (script === "chinese" && font.script === "japanese"));
}
