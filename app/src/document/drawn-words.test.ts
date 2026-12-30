// Letters that a PDF's own font doesn't have, such as ş or 李. pdf.js alone leaves drawing them to the next program, and
// Chrome's reader, Apple's Quick Look and others then show nothing or leave them out. So our worker patch draws them.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { form, open, typedText, widget } from "./form-fixture.ts";

// pdf.js uses a canvas in a browser, and not in Node unless it's told to.
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", async (importOriginal) => {
  const pdfjs = await importOriginal<typeof import("pdfjs-dist/legacy/build/pdf.mjs")>();
  return { ...pdfjs, getDocument: (options: object) => pdfjs.getDocument({ ...options, isOffscreenCanvasSupported: true }) };
});

/** A browser's canvas, as far as words need it: every letter is half as wide as high, and a Chinese one as wide as high. */
class LetterCanvas {
  /** Each text that was drawn whole, not over an edge. */
  static drawn: string[] = [];
  static color = "";
  /** What it says it holds where nothing was drawn, and the most dots it can hold. */
  static noise = 0;
  static most = Infinity;
  static canMeasure = true;
  font = "";
  fillStyle = "";
  constructor(public width: number, public height: number) {}
  getContext() { return this; }
  measureText(text: string) {
    if (!LetterCanvas.canMeasure) throw new RangeError("Out of memory");
    const wide = Array.from(text).filter((letter) => /\p{Script=Han}/u.test(letter)).length;
    return { width: ((Array.from(text).length + wide) * Number.parseFloat(this.font)) / 2 };
  }
  fillText(text: string, x: number, y: number) {
    const high = Number.parseFloat(this.font);
    if (x < 0 || y < 0.7 * high || x + this.measureText(text).width > this.width || y + 0.2 * high > this.height) return;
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
  Object.assign(LetterCanvas, { drawn: [], noise: 0, most: Infinity, canMeasure: true });
});
afterEach(() => { vi.unstubAllGlobals(); });

const asText = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
const marksIn = async (bytes: Uint8Array) => (await (await open(bytes)).pdf.getPage(1)).getAnnotations();
/** An object as a copy has it last. */
const lastIn = (bytes: Uint8Array, number: string) => asText(bytes).split(`\n${number} 0 obj`).at(-1)!.split("endobj")[0]!;

/** Saves the form with an answer in its first field, and gives the copy with the look the answer has in it. */
async function saveAnswer(value: string, more = "", ofForm = "") {
  const { document, give } = await open(form({
    1: "<< /Type /Catalog /Pages 2 0 R /AcroForm 15 0 R >>",
    5: widget(`/T (person[0]) ${more.includes("/FT") ? "" : "/FT /Tx"} ${more}`),
    15: `<< /Fields [5 0 R] /DR << /Font << /Helv 13 0 R >> >> ${ofForm} >>`,
  }));
  give("5R", value);
  const { bytes, missing } = await document.saveCopy();
  expect(missing).toEqual([]);
  const { fieldValue, textContent } = (await marksIn(bytes)).find(({ id }) => id === "5R")!;
  // pdf.js puts the text of the look into the field on the page, and the answer itself where there is none.
  expect([fieldValue, textContent?.join("\n") ?? fieldValue].flat()).toEqual([value, value]);
  const copy = asText(bytes);
  return { look: /\/Tx BMC q\s(.*?)\sQ EMC/s.exec(copy)?.[1], asksToDraw: copy.includes("/NeedAppearances true") };
}

/** Saves words put on the page, and gives them as they are in the copy. */
async function saveWords({ value = "李小龍", ...more }: { value?: string; rotation?: number; rect?: readonly number[]; color?: readonly number[] } = {}) {
  const { document, pdf } = await open(form());
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", { ...typedText(value), ...more });
  const { bytes } = await document.saveCopy();
  LetterCanvas.canMeasure = true;
  const { contentsObj, textContent } = (await marksIn(bytes)).find(({ subtype }) => subtype === "FreeText")!;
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
  ["in cells from right to left, but its numbers from left to right", "/Ff 16777216 /MaxLen 10 /Q 2", "אבי12", ["1", "2", "י", "ב", "א"], "0 g /Words 12 Tf 1 0 0 1 96 6.93 Tm"],
  ["with a cell for every letter, and none wider than its cell", "/Ff 16777216 /MaxLen 30 /DA (/Helv 0 Tf 0 g)", "李小龍", ["李", "小", "龍"], "0 g /Words 6 Tf 1 0 0 1 0 8.47 Tm"],
  ["in rows", "/Ff 4096 /Rect [10 10 190 60]", "Ayşe Doğan ".repeat(5), ["Ayşe Doğan Ayşe Doğan Ayşe", "Doğan Ayşe Doğan Ayşe Doğan"], "0 g /Words 12 Tf 1 0 0 1 2 37.15 Tm"],
  ["in rows without spaces", "/Ff 4096 /Rect [10 10 190 60]", "李".repeat(20), ["李".repeat(14), "李".repeat(6)], "0 g /Words 12 Tf 1 0 0 1 2 37.15 Tm"],
  ["as large as it fits, in the form's color", "/DA (/Helv 0 Tf 0 0 1 rg)", "Ayşe", ["Ayşe"], "0 0 1 rg /Words 13.33 Tf 1 0 0 1 2 6.59 Tm"],
])("Rule: an answer with letters that the form's font doesn't have is drawn into the copy, %s", async (_, more, value, drawn, look) => {
  expect(await saveAnswer(value, more)).toEqual({ look: `BT ${look} (A) Tj ET`, asksToDraw: false });
  expect(LetterCanvas.drawn).toEqual(drawn);
});

test.each([
  [0, [10, 100, 90, 120], "1 0 0 1 0 0 cm", "10 100"],
  [90, [10, 100, 30, 180], "0 1 -1 0 0 0 cm", "100 -30"],
  [180, [10, 100, 90, 120], "-1 0 0 -1 0 0 cm", "-90 -120"],
  [270, [10, 100, 30, 180], "0 -1 1 0 0 0 cm", "-180 10"],
])("Rule: words put on a page turned by %i degrees are drawn into the copy, and can still be searched and copied there", async (rotation, rect, turn, corner) => {
  const { says, shows, look } = await saveWords({ rotation, rect });
  expect([says, shows, LetterCanvas.drawn]).toEqual(["李小龍", ["李小龍"], ["李小龍"]]);
  expect(look).toEqual(["q", turn, `${corner} 80 20 re W n`, `1 0 0 1 ${corner} cm`, "BT 0 g /Words 12 Tf 1 0 0 1 0 8 Tm (A) Tj ET"]);
});

test("Rule: drawn words are read back from the copy as they were typed, in every direction and row, and to their end", async () => {
  for (const value of ["مرحبا", "Nadav נדב 12", "李小龍\nAyşe", "Ayşe Doğan\n".repeat(20).trim()]) {
    expect((await saveWords({ value })).shows).toEqual(value.split("\n"));
    await saveAnswer(value, "/Ff 4096 /Rect [10 10 190 190]");
  }
});

test.each<[string, { value?: string; rect?: readonly number[] }, boolean]>([
  ["given other words loses the look of the old ones", { value: "Aş\n3" }, false],
  ["moved keeps its look", { rect: [10, 140, 90, 160] }, true],
])("Rule: where nothing can be drawn, a text box that is %s", async (_, change, keepsLook) => {
  LetterCanvas.noise = 1;
  const { document, pdf } = await open(form({
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [15 0 R] >>",
    // Another program's: "Aş", a line break of its own kind, "2".
    15: "<< /Type /Annot /Subtype /FreeText /Rect [10 100 90 120] /DA (/Helv 12 Tf 0 g) /Contents <FEFF0041015F000D0032> /AP << /N 4 0 R >> >>",
  }));
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", { ...typedText("Aş\n2"), ...change, id: "15R" });
  const { bytes } = await document.saveCopy();
  expect(await marksIn(bytes)).toMatchObject([{ contentsObj: { str: change.value ?? "Aş\n2" } }]);
  expect(lastIn(bytes, "15").includes("/AP")).toBe(keepsLook);
});

test("Rule: every answer and text box has its own picture, and keeps it when the copy is changed and saved again", async () => {
  const { document, give, pdf } = await open(form({ 12: widget("/FT /Tx /T (city)") }));
  give("5R", "Ayşe");
  give("12R", "Łódź");
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("李小龍"));
  const first = await open((await document.saveCopy()).bytes);
  first.give("5R", "Żaneta");
  const { bytes } = await first.document.saveCopy();
  expect(new Set(LetterCanvas.drawn)).toEqual(new Set(["Ayşe", "Łódź", "李小龍", "Żaneta"]));
  // The look that each field and text box has last names the font that holds its picture.
  const looks = ["5", "12", /(\d+) 0 obj\s*<<[^>]*\/FreeText/.exec(asText(bytes))![1]!].map((number) => /\/N (\d+) 0 R/.exec(lastIn(bytes, number))![1]!);
  const fonts = looks.map((number) => /\/Words (\d+) 0 R/.exec(lastIn(bytes, number))![1]!);
  expect(new Set(fonts).size).toBe(3);
  expect(fonts.map((number) => /\/Type3/.test(lastIn(bytes, number)))).toEqual([true, true, true]);
});

test("Rule: a form that asks the next program to draw its answers gets them drawn too, except a list with other letters", async () => {
  const [asks, list] = ["/NeedAppearances true", "/FT /Ch /Opt [<FEFF674E> (Ada)]"];
  expect(await saveAnswer("Anna", "", asks)).toMatchObject({ look: "BT /Helv 12 Tf 0 g 1 0 0 1 0 0 Tm 2 6.93 Td (Anna) Tj ET" });
  expect(await saveAnswer("Ayşe", "", asks)).toMatchObject({ look: "BT 0 g /Words 12 Tf 1 0 0 1 2 6.93 Tm (A) Tj ET" });
  expect(await saveAnswer("李", list, asks)).toEqual({ look: undefined, asksToDraw: true });
});

test("Rule: drawn words have the color that the form or the person gave them", async () => {
  await saveAnswer("Ayşe", "/DA (/Helv 12 Tf 0 0 1 rg)");
  expect(LetterCanvas.color).toBe("#0000ff");
  await saveWords({ color: [204, 0, 0] });
  expect(LetterCanvas.color).toBe("#cc0000");
});

test.each([["gives noise for what a canvas holds", { noise: 1 }], ["has no room for the picture", { most: 64 }], ["can't measure letters", { canMeasure: false }]])("Rule: where a browser %s, the copy still has every word", async (_, canvas) => {
  Object.assign(LetterCanvas, canvas);
  // Then the next program is asked to draw them, as pdf.js does by itself.
  expect(await saveAnswer("Ayşe")).toEqual({ look: undefined, asksToDraw: true });
  expect(await saveWords()).toMatchObject({ says: "李小龍", look: undefined });
});
