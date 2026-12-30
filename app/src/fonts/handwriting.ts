import { handwritingFonts, type HandwritingFontSpec } from "../signature/type.ts";

// Keep even the smallest file out of the initial page download.
import caveatCyrillic from "@fontsource/caveat/files/caveat-cyrillic-400-normal.woff2?url&no-inline";
import caveatCyrillicExtended from "@fontsource/caveat/files/caveat-cyrillic-ext-400-normal.woff2?url&no-inline";
import caveatLatin from "@fontsource/caveat/files/caveat-latin-400-normal.woff2?url&no-inline";
import caveatLatinExtended from "@fontsource/caveat/files/caveat-latin-ext-400-normal.woff2?url&no-inline";
import dancingScriptLatin from "@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url&no-inline";
import dancingScriptLatinExtended from "@fontsource/dancing-script/files/dancing-script-latin-ext-400-normal.woff2?url&no-inline";
import dancingScriptVietnamese from "@fontsource/dancing-script/files/dancing-script-vietnamese-400-normal.woff2?url&no-inline";
import maShanZhengChinese from "@fontsource/ma-shan-zheng/files/ma-shan-zheng-chinese-simplified-400-normal.woff2?url&no-inline";
import maShanZhengLatin from "@fontsource/ma-shan-zheng/files/ma-shan-zheng-latin-400-normal.woff2?url&no-inline";
import yomogiCyrillic from "@fontsource/yomogi/files/yomogi-cyrillic-400-normal.woff2?url&no-inline";
import yomogiJapanese from "@fontsource/yomogi/files/yomogi-japanese-400-normal.woff2?url&no-inline";
import yomogiLatin from "@fontsource/yomogi/files/yomogi-latin-400-normal.woff2?url&no-inline";
import yomogiLatinExtended from "@fontsource/yomogi/files/yomogi-latin-ext-400-normal.woff2?url&no-inline";
import yomogiVietnamese from "@fontsource/yomogi/files/yomogi-vietnamese-400-normal.woff2?url&no-inline";
import nanumPenScriptKorean from "@fontsource/nanum-pen-script/files/nanum-pen-script-korean-400-normal.woff2?url&no-inline";
import nanumPenScriptLatin from "@fontsource/nanum-pen-script/files/nanum-pen-script-latin-400-normal.woff2?url&no-inline";
import arefRuqaaArabic from "@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-400-normal.woff2?url&no-inline";
import arefRuqaaLatin from "@fontsource/aref-ruqaa/files/aref-ruqaa-latin-400-normal.woff2?url&no-inline";
import arefRuqaaLatinExtended from "@fontsource/aref-ruqaa/files/aref-ruqaa-latin-ext-400-normal.woff2?url&no-inline";
import gveretLevinHebrew from "@fontsource/gveret-levin/files/gveret-levin-hebrew-400-normal.woff2?url&no-inline";
import gveretLevinLatin from "@fontsource/gveret-levin/files/gveret-levin-latin-400-normal.woff2?url&no-inline";
import kalamDevanagari from "@fontsource/kalam/files/kalam-devanagari-400-normal.woff2?url&no-inline";
import kalamLatin from "@fontsource/kalam/files/kalam-latin-400-normal.woff2?url&no-inline";
import kalamLatinExtended from "@fontsource/kalam/files/kalam-latin-ext-400-normal.woff2?url&no-inline";

type FontId = HandwritingFontSpec["id"];

// Request every script together. Requests for individual slices would reveal letters of the name.
const files: Record<FontId, string[]> = {
  caveat: [caveatCyrillic, caveatCyrillicExtended, caveatLatinExtended, caveatLatin],
  "dancing-script": [dancingScriptVietnamese, dancingScriptLatinExtended, dancingScriptLatin],
  "ma-shan-zheng": [maShanZhengChinese, maShanZhengLatin],
  yomogi: [yomogiCyrillic, yomogiJapanese, yomogiVietnamese, yomogiLatinExtended, yomogiLatin],
  "nanum-pen-script": [nanumPenScriptKorean, nanumPenScriptLatin],
  "aref-ruqaa": [arefRuqaaArabic, arefRuqaaLatinExtended, arefRuqaaLatin],
  "gveret-levin": [gveretLevinHebrew, gveretLevinLatin],
  kalam: [kalamDevanagari, kalamLatinExtended, kalamLatin],
};

/** The files for a name in Latin letters. */
export const latinHandwriting: readonly string[] = handwritingFonts.filter(({ script }) => script === "latin").flatMap(({ id }) => files[id]);

const requested = new WeakMap<FontFaceSet, Set<FontId>>();

export async function loadHandwriting({ ownerDocument, font }: { ownerDocument: Document; font: HandwritingFontSpec }): Promise<void> {
  const { fonts } = ownerDocument;
  let ids = requested.get(fonts);
  if (!ids) {
    ids = new Set();
    requested.set(fonts, ids);
  }
  if (ids.has(font.id)) return;
  ids.add(font.id);
  try {
    const { FontFace } = ownerDocument.defaultView!;
    const faces = files[font.id].map((url) => new FontFace(font.displayName, `url("${url}")`));
    await Promise.all(faces.map((face) => face.load()));
    for (const face of faces) fonts.add(face);
  } catch {
    ids.delete(font.id);
    console.error("handwriting.load_failed");
  }
}
