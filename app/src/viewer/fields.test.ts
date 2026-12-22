// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { AnnotationLayer, getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, SimpleLinkService } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { expect, onTestFinished, test, vi } from "vitest";
import { keepAnswers } from "./fields.ts";

const look = "/Tx BMC BT /Helv 12 Tf 2 5 Td (first words) Tj ET EMC";
const widget = (more: string) => `<< /Type /Annot /Subtype /Widget /Rect [10 10 190 30] /DA (/Helv 12 Tf 0 g) ${more} >>`;
const words = (name: string, more = "") => widget(`/FT /Tx /T (${name}) /V (first words) /AP << /N 4 0 R >> ${more}`);

/** One page with a field of each kind that pdf.js needs help with, and a plain one. */
function formPdf(): Uint8Array {
  const fields = [
    words("plain"),
    words("password", "/Ff 8192"),
    words("password of several lines", "/Ff 12288"),
    widget("/FT /Btn /Ff 32768 /T (round) /AP << /N << /yes 4 0 R /Off 4 0 R >> >>"),
    widget("/FT /Btn /Ff 32768 /T (round without a look)"),
    "<< /FT /Ch /Ff 131072 /T (list) /V (1) /Opt [(10) (1) (2)] /Kids [11 0 R 12 0 R] >>",
    widget("/Parent 10 0 R"),
    widget("/Parent 10 0 R"),
    widget("/FT /Ch /Ff 2097152 /T (several) /V [(a) (c)] /Opt [(a) (b) (c)]"),
  ];
  const link = "<< /Type /Annot /Subtype /Link /Rect [10 40 190 60] /A << /S /URI /URI (https://example.com/) >> >>";
  const numbers = (indexes: number[]) => indexes.map((index) => `${index + 5} 0 R`).join(" ");
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${numbers([0, 1, 2, 3, 4, 5, 8, 10, 16])}] /DR << /Font << /Helv 14 0 R >> >> >> >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [${numbers([0, 1, 2, 3, 4, 6, 7, 8, 11, 12, 14, 15, 17, 18, 20, 21, 22, 23, 24])} ${words("loose")} ${link}] >>`,
    `<< /Type /XObject /Subtype /Form /BBox [0 0 180 20] /Resources << /Font << /Helv 14 0 R >> >> /Length ${look.length} >>\nstream\n${look}\nendstream`,
    ...fields,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /FT /Tx /T (twice) /V (first words) /DA (/Helv 12 Tf 0 g) /Kids [16 0 R 17 0 R] >>",
    widget("/Parent 15 0 R /AP << /N 4 0 R >>"),
    widget("/Parent 15 0 R /AP << /N 4 0 R >>"),
    // The form's own index of fields leaves this list out.
    "<< /FT /Ch /Ff 131072 /T (unlisted) /V (1) /Opt [(1) (2) (3)] /Kids [19 0 R 20 0 R] >>",
    widget("/Parent 18 0 R"),
    widget("/Parent 18 0 R"),
    // And of this field it knows only the first copy.
    "<< /FT /Tx /T (half) /V (first words) /DA (/Helv 12 Tf 0 g) /Kids [22 0 R] >>",
    widget("/Parent 21 0 R /AP << /N 4 0 R >>"),
    widget("/Parent 21 0 R /AP << /N 4 0 R >>"),
    "<< /FT /Btn /Ff 32768 /T (unlisted round) /Kids [25 0 R 26 0 R] >>",
    widget("/Parent 24 0 R /AP << /N << /a 4 0 R /Off 4 0 R >> >>"),
    widget("/Parent 24 0 R /AP << /N << /b 4 0 R /Off 4 0 R >> >>"),
    words("unlisted password", "/Ff 8192"),
    widget("/FT /Tx /V (first words) /AP << /N 4 0 R >>"),
    widget("/FT /Tx /V (first words) /AP << /N 4 0 R >>"),
  ];
  let pdf = "%PDF-1.7\n";
  const rows = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const size = rows.length + 1;
  const start = pdf.length;
  return new TextEncoder().encode(`${pdf}xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

async function open(data: Uint8Array): Promise<PDFDocumentProxy> {
  const task = getDocument({ data, verbosity: 0 });
  onTestFinished(() => task.destroy());
  return task.promise;
}

const cannotSave = "No answer can be saved here.";

/** Shows the form. `draw` draws its page as pdf.js's viewer does each time the page comes into view, and waits till it's ready. */
async function show(pdf: PDFDocumentProxy) {
  const listeners = new AbortController();
  onTestFinished(() => listeners.abort());
  const eventBus = new EventBus();
  const pages = document.createElement("div");
  document.body.replaceChildren(pages);
  keepAnswers({ pdf, eventBus, pages, cannotSave, signal: listeners.signal });
  const page = await pdf.getPage(1);
  const named = <Kind extends HTMLElement = HTMLInputElement>(name: string) => [...pages.querySelectorAll<Kind>(`[name="${name}"]`)];
  async function startDrawing(): Promise<HTMLElement> {
    const div = document.createElement("div");
    const layer = document.createElement("div");
    layer.className = "annotationLayer";
    div.append(layer);
    pages.replaceChildren(div);
    const shared = { div: layer, page, viewport: page.getViewport({ scale: 1 }), linkService: new SimpleLinkService(), annotationStorage: pdf.annotationStorage };
    const options = { annotations: await page.getAnnotations(), renderForms: true, fieldObjects: await pdf.getFieldObjects() };
    await new AnnotationLayer(shared as never).render({ ...shared, ...options } as never);
    eventBus.dispatch("annotationlayerrendered", { source: { div, pdfPage: page } });
    return layer;
  }
  async function draw(): Promise<void> {
    const layer = await startDrawing();
    await vi.waitFor(() => expect(layer.className).toBe("annotationLayer is-ready"));
  }
  return { pages, named, startDrawing, draw };
}

function type(input: HTMLInputElement, text: string): void {
  input.value += text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("blur"));
}

test("Rule: an answer typed over a PDF's own words is still there when its page comes back, and typing goes on from it", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  expect(named("plain")[0]!.value).toBe("first words");
  type(named("plain")[0]!, ", then more");

  await draw();
  const again = named("plain")[0]!;
  expect(again.value).toBe("first words, then more");
  again.dispatchEvent(new Event("blur"));
  expect(again.value).toBe("first words, then more");
  type(again, " and more");

  const saved = await open(await pdf.saveDocument());
  expect((await saved.getFieldObjects())!.get("plain")).toMatchObject([{ value: "first words, then more and more" }]);
});

test("Rule: a field whose answer the saved PDF would lose can't be filled in, not even for a moment, and says so", async () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(`${import.meta.dirname}/fields.css`, "utf8");
  document.head.append(style);
  onTestFinished(() => style.remove());
  const { pages, named, startDrawing } = await show(await open(formPdf()));
  const layer = await startDrawing();
  const lost = ["password", "password of several lines", "unlisted password", "round without a look", "loose"];
  const isShown = (name: string) => getComputedStyle(named(name)[0]!).visibility !== "hidden";
  expect(lost.filter(isShown)).toEqual([]);

  await vi.waitFor(() => expect(layer.className).toContain("is-ready"));
  expect(lost.filter(isShown)).toEqual(lost);
  for (const name of lost) expect(named(name)).toMatchObject([{ disabled: true, title: cannotSave }]);
  for (const name of ["plain", "round", "list"]) expect(named(name)[0]).toMatchObject({ disabled: false, title: "" });
  expect(pages.querySelector("a")!.title).toBe("https://example.com/");
});

test("Rule: a page whose fields can't be read keeps them closed, and leaves no error behind", async () => {
  const pdf = await open(formPdf());
  const { startDrawing } = await show(pdf);
  const page = await pdf.getPage(1);
  vi.spyOn(page, "getAnnotations").mockResolvedValueOnce(await page.getAnnotations()).mockRejectedValueOnce(new Error("Damaged page"));
  const layer = await startDrawing();
  await new Promise((resolve) => setTimeout(resolve));
  expect(layer.className).toBe("annotationLayer");
});

test("Rule: fields without a name are never taken for copies of one another", async () => {
  const { named, draw } = await show(await open(formPdf()));
  await draw();
  type(named("")[0]!, " and more");
  await draw();
  expect(named("").map(({ value }) => value)).toEqual(["first words and more", "first words"]);
});

test("Rule: every copy of a text field shows and keeps the last answer, also after the person passes through it", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  const [first, second] = named("twice");
  type(first!, " and more");
  second!.dispatchEvent(new Event("blur"));
  expect(second!.value).toBe("first words and more");
  type(second!, "!");
  expect(first!.value).toBe("first words and more!");
  await draw();
  for (const copy of named("twice")) copy.dispatchEvent(new Event("blur"));
  expect(named("twice").map(({ value }) => value)).toEqual(["first words and more!", "first words and more!"]);
  const saved = await open(await pdf.saveDocument());
  expect((await saved.getFieldObjects())!.get("twice")).toContainEqual(expect.objectContaining({ value: "first words and more!" }));
});

test("Rule: a copy that the form's index leaves out follows the others, on this page and when its own page comes into view", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  type(named("half")[0]!, ", then more");
  expect(named("half").map(({ value }) => value)).toEqual(["first words, then more", "first words, then more"]);
  type(named("half")[1]!, "!");
  expect(named("half").map(({ value }) => value)).toEqual(["first words, then more!", "first words, then more!"]);

  function chooseAlone(index: number, value: string): void {
    const lists = named<HTMLSelectElement>("unlisted");
    // The other copy is on a page that isn't drawn.
    lists[1 - index]!.remove();
    for (const option of lists[index]!.options) option.selected = option.value === value;
    lists[index]!.dispatchEvent(new Event("input", { bubbles: true }));
  }
  for (const [index, value] of [[0, "2"], [1, "3"]] as const) {
    chooseAlone(index, value);
    await draw();
    expect(named<HTMLSelectElement>("unlisted").map((list) => list.value)).toEqual([value, value]);
  }
  named("half")[1]!.remove();
  type(named("half")[0]!, " Done");
  await draw();
  expect(named("half").map(({ value }) => value)).toEqual(["first words, then more! Done", "first words, then more! Done"]);
});

test("Rule: a choice among round buttons is never taken for the answer of the others", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  const [chosen, other] = named("unlisted round");
  chosen!.checked = true;
  for (const event of ["input", "change", "input"]) chosen!.dispatchEvent(new Event(event, { bubbles: true }));
  await draw();
  expect(named("unlisted round").map(({ checked }) => checked)).toEqual([true, false]);
  expect(pdf.annotationStorage.getRawValue(other!.dataset.elementId!)).not.toMatchObject({ value: true });
});

test("Rule: an answer that the PDF's own Reset button took away doesn't come back with its page", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  type(named("plain")[0]!, ", then more");
  // This is what pdf.js's Reset does with every field in the index, on this page or another.
  pdf.annotationStorage.setValue(named("plain")[0]!.dataset.elementId!, { value: "" });
  await draw();
  expect(named("plain")[0]!.value).toBe("");
});

test("Rule: a choice in one copy of a list counts for all of them, and shows right when their page comes back", async () => {
  const pdf = await open(formPdf());
  const { named, draw } = await show(pdf);
  await draw();
  const list = (name: string, index = 0) => named<HTMLSelectElement>(name)[index]!;
  const chosen = () => [list("list"), list("list", 1), list("several")].map(({ options }) => [...options].filter(({ selected }) => selected).map(({ value }) => value));
  function choose(select: HTMLSelectElement, ...values: string[]): void {
    for (const option of select.options) option.selected = values.includes(option.value);
    select.dispatchEvent(new Event("input", { bubbles: true }));
  }
  expect(chosen()).toEqual([["1"], ["1"], ["a", "c"]]);
  choose(list("list", 1), "2");
  expect(chosen()).toEqual([["2"], ["2"], ["a", "c"]]);
  choose(list("several"), "a", "b");
  // The other copy may be on a page that isn't drawn.
  const other = list("list", 1);
  other.remove();
  choose(list("list"), "10");
  expect(pdf.annotationStorage.getRawValue(other.dataset.elementId!)).toMatchObject({ value: "10" });
  choose(list("unlisted"), "2");
  choose(list("unlisted", 1), "3");
  expect(pdf.annotationStorage.getRawValue(list("unlisted").dataset.elementId!)).toMatchObject({ value: "3" });
  await draw();
  // "1" is a part of "10", and pdf.js alone would show it as chosen too.
  expect(chosen()).toEqual([["10"], ["10"], ["a", "b"]]);
  expect([list("unlisted").value, list("unlisted", 1).value]).toEqual(["3", "3"]);

  const saved = await open(await pdf.saveDocument());
  const inFile = await (await saved.getPage(1)).getAnnotations() as { fieldName?: string; fieldValue?: unknown }[];
  const answersTo = (...names: string[]) => inFile.filter(({ fieldName }) => names.includes(fieldName!)).map(({ fieldValue }) => fieldValue);
  expect(answersTo("list", "several")).toEqual([["10"], ["10"], ["a", "b"]]);
  expect(answersTo("unlisted")).toEqual([["3"], ["3"]]);
});
