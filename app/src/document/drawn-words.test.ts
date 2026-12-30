// Letters that a PDF's own font doesn't have, such as ş or 李. pdf.js alone leaves drawing them to the next program, and
// Chrome's reader, Apple's Quick Look and others then show nothing or leave them out. So our worker patch draws them.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { form, open, typedText, widget } from "./form-fixture.ts";

// pdf.js uses a canvas in a browser, and not in Node unless it's told to.
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", async (importOriginal) => {
  const pdfjs = await importOriginal<typeof import("pdfjs-dist/legacy/build/pdf.mjs")>();
  return { ...pdfjs, getDocument: (options: object) => pdfjs.getDocument({ ...options, isOffscreenCanvasSupported: true }) };
});

/** A browser's canvas, as far as words need it: every letter is half as wide as high. */
class LetterCanvas {
  static drawn: string[] = [];
  static color = "";
  /** What it says it holds where nothing was drawn, and the most dots it can hold. */
  static noise = 0;
  static most = Infinity;
  font = "";
  fillStyle = "";
  constructor(public width: number, public height: number) {}
  getContext() { return this; }
  measureText(text: string) { return { width: (Array.from(text).length * Number.parseFloat(this.font)) / 2 }; }
  fillText(text: string) {
    LetterCanvas.drawn.push(text);
    LetterCanvas.color = this.fillStyle;
  }
  getImageData(_x: number, _y: number, width: number, height: number) {
    if (width * height > LetterCanvas.most) throw new RangeError("Out of memory");
    return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(LetterCanvas.noise) };
  }
}
beforeEach(() => {
  vi.stubGlobal("OffscreenCanvas", LetterCanvas);
  Object.assign(LetterCanvas, { drawn: [], noise: 0, most: Infinity });
});
afterEach(() => { vi.unstubAllGlobals(); });

const asText = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

/** Saves the form with an answer in its first field, and gives the copy with the look the answer has in it. */
async function saveAnswer(value: string, more = "") {
  const { document, give } = await open(form({
    1: "<< /Type /Catalog /Pages 2 0 R /AcroForm 15 0 R >>",
    5: widget(`/FT /Tx /T (person[0]) ${more}`),
    15: "<< /Fields [5 0 R] /DR << /Font << /Helv 13 0 R >> >> >>",
  }));
  give("5R", value);
  const { bytes, missing } = await document.saveCopy();
  expect(missing).toEqual([]);
  expect((await (await open(bytes)).read()).get("5R")).toBe(value);
  const copy = asText(bytes);
  return { look: /\/Tx BMC q (.*) Q EMC/.exec(copy)?.[1], asksToDraw: copy.includes("/NeedAppearances true") };
}

/** Saves words put on the page, and gives them as they are in the copy. */
async function saveWords(more: { rotation?: number; color?: readonly number[] } = {}) {
  const { document, pdf } = await open(form());
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", { ...typedText("李小龍"), ...more });
  const { bytes } = await document.saveCopy();
  const marks = await (await (await open(bytes)).pdf.getPage(1)).getAnnotations();
  const { contentsObj, textContent } = marks.find(({ subtype }) => subtype === "FreeText")!;
  return { says: contentsObj.str, shows: textContent, look: /stream\n(q\n.*)\nQ\s*endstream/s.exec(asText(bytes))?.[1]?.split("\n") };
}

test("Rule: an answer in the form's own letters is written with the form's font", async () => {
  expect(await saveAnswer("Anna")).toEqual({ look: "BT /Helv 12 Tf 0 g 1 0 0 1 0 0 Tm 2 6.93 Td (Anna) Tj ET", asksToDraw: false });
  expect(LetterCanvas.drawn).toEqual([]);
});

test.each<[string, string, string, string[], string]>([
  ["where another answer would stand", "", "Ayşe", ["Ayşe"], "0 g /Words 12 Tf 1 0 0 1 2 6.93 Tm"],
  ["in the middle", "/Q 1", "Ayşe", ["Ayşe"], "0 g /Words 12 Tf 1 0 0 1 78 6.93 Tm"],
  ["at the right", "/Q 2", "Ayşe", ["Ayşe"], "0 g /Words 12 Tf 1 0 0 1 154 6.93 Tm"],
  ["with a cell for every letter", "/Ff 16777216 /MaxLen 10", "Ayşe", ["A", "y", "ş", "e"], "0 g /Words 12 Tf 1 0 0 1 6 6.93 Tm"],
  ["in the cells at the right", "/Ff 16777216 /MaxLen 10 /Q 2", "Ayşe", ["A", "y", "ş", "e"], "0 g /Words 12 Tf 1 0 0 1 114 6.93 Tm"],
  ["in rows", "/Ff 4096", "Ayşe Doğan ".repeat(5), ["Ayşe Doğan Ayşe Doğan Ayşe", "Doğan Ayşe Doğan Ayşe Doğan"], "0 g /Words 12 Tf 1 0 0 1 2 5.67 Tm"],
  ["in rows without spaces", "/Ff 4096", "李".repeat(40), ["李".repeat(29), "李".repeat(11)], "0 g /Words 12 Tf 1 0 0 1 2 5.67 Tm"],
  ["as large as it fits, in the form's color", "/DA (/Helv 0 Tf 0 0 1 rg)", "Ayşe", ["Ayşe"], "0 0 1 rg /Words 13.33 Tf 1 0 0 1 2 6.59 Tm"],
])("Rule: an answer with letters that the form's font doesn't have is drawn into the copy, %s", async (_, more, value, drawn, look) => {
  expect(await saveAnswer(value, more)).toEqual({ look: `BT ${look} (A) Tj ET`, asksToDraw: false });
  expect(LetterCanvas.drawn).toEqual(drawn);
});

test.each([
  [0, "1 0 0 1 0 0 cm", "10 100 80 20", "10 100", "0 8"],
  [90, "0 1 -1 0 0 0 cm", "100 -90 20 80", "100 -90", "0 68"],
  [180, "-1 0 0 -1 0 0 cm", "-90 -120 80 20", "-90 -120", "0 8"],
  [270, "0 -1 1 0 0 0 cm", "-120 10 20 80", "-120 10", "0 68"],
])("Rule: words put on a page turned by %i degrees are drawn into the copy, and can still be searched and copied there", async (rotation, turn, box, corner, start) => {
  const { says, shows, look } = await saveWords({ rotation });
  expect([says, shows, LetterCanvas.drawn]).toEqual(["李小龍", ["李小龍"], ["李小龍"]]);
  expect(look).toEqual(["q", turn, `${box} re W n`, `1 0 0 1 ${corner} cm`, `BT 0 g /Words 12 Tf 1 0 0 1 ${start} Tm (A) Tj ET`]);
});

test("Rule: drawn words have the color that the form or the person gave them", async () => {
  await saveAnswer("Ayşe", "/DA (/Helv 12 Tf 0 0 1 rg)");
  expect(LetterCanvas.color).toBe("#0000ff");
  await saveWords({ color: [204, 0, 0] });
  expect(LetterCanvas.color).toBe("#cc0000");
});

test.each([["gives noise for what a canvas holds", { noise: 1 }], ["has no room for the picture", { most: 64 }]])("Rule: where a browser %s, the copy still has every word", async (_, canvas) => {
  Object.assign(LetterCanvas, canvas);
  // Then the next program is asked to draw them, as pdf.js does by itself.
  expect(await saveAnswer("Ayşe")).toEqual({ look: undefined, asksToDraw: true });
  expect(await saveWords()).toMatchObject({ says: "李小龍", look: undefined });
});
