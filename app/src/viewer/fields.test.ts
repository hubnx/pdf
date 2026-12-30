// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { AnnotationLayer, getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EventBus, SimpleLinkService } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { expect, onTestFinished, test, vi } from "vitest";
import { saveCheckedCopy } from "../document/checked-copy.ts";
import { answer, button, form, size } from "../document/form-fixture.ts";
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

/** Shows the form. `draw` draws a page as pdf.js's viewer does each time the page comes into view, and waits till it's ready. */
async function show(pdf: PDFDocumentProxy) {
  const listeners = new AbortController();
  onTestFinished(() => listeners.abort());
  const eventBus = new EventBus();
  const pages = document.createElement("div");
  document.body.replaceChildren(pages);
  keepAnswers({ pdf, eventBus, pages, cannotSave, signal: listeners.signal });
  const named = <Kind extends HTMLElement = HTMLInputElement>(name: string) => [...pages.querySelectorAll<Kind>(`[name="${name}"]`)];
  async function startDrawing(pageNumber = 1, isBesideOthers = false): Promise<HTMLElement> {
    const page = await pdf.getPage(pageNumber);
    const div = document.createElement("div");
    const layer = document.createElement("div");
    layer.className = "annotationLayer";
    div.append(layer);
    if (!isBesideOthers) pages.replaceChildren();
    pages.append(div);
    const shared = { div: layer, page, viewport: page.getViewport({ scale: 1 }), linkService: new SimpleLinkService(), annotationStorage: pdf.annotationStorage };
    const options = { annotations: await page.getAnnotations(), renderForms: true, fieldObjects: await pdf.getFieldObjects() };
    await new AnnotationLayer(shared as never).render({ ...shared, ...options } as never);
    // In a browser, a round button that is on when it's added puts out the others of its name.
    for (const button of div.querySelectorAll<HTMLInputElement>("[type=radio][checked]")) button.checked = true;
    // pdf.js sends it again at each zoom.
    for (let times = 0; times < 2; times += 1) eventBus.dispatch("annotationlayerrendered", { source: { div, pdfPage: page } });
    return layer;
  }
  async function draw(...page: Parameters<typeof startDrawing>): Promise<void> {
    const layer = await startDrawing(...page);
    await vi.waitFor(() => expect(layer.className).toBe("annotationLayer is-ready"));
  }
  return { pages, named, startDrawing, draw };
}

function type(input: HTMLInputElement, text: string): void {
  input.value += text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("blur"));
}

function choose(button: HTMLInputElement, isOn = true): void {
  button.checked = isOn;
  for (const event of ["input", "change"]) button.dispatchEvent(new Event(event, { bubbles: true }));
}

async function answersIn(pdf: PDFDocumentProxy, ...names: string[]): Promise<unknown[]> {
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => (await pdf.getPage(index + 1)).getAnnotations()));
  return (pages.flat() as { fieldName?: string; fieldValue?: unknown }[]).filter(({ fieldName }) => names.includes(fieldName!)).map(({ fieldValue }) => fieldValue);
}

const references = (objects: number[]) => objects.map((object) => `${object} 0 R`).join(" ");
const indexOf = (...fields: number[]) => `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${references(fields)}] /DR << /Font << /Helv 13 0 R >> >> >> >>`;
const twoPages = "<< /Type /Pages /Kids [3 0 R 15 0 R] /Count 2 >>";
const resetButton = "<< /Type /Annot /Subtype /Link /Rect [10 40 190 60] /A << /S /ResetForm >> >>";
const pageOf = (...fields: number[]) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [${references(fields)}] >>`;

test("Rule: a long word that went on in the next row is still one word when the copy is opened again and typing goes on", async () => {
  const pdf = await open(form({ 5: widget("/FT /Tx /T (rows) /Ff 4096 /Rect [10 10 190 60]") }));
  pdf.annotationStorage.setValue("5R", { value: "See https://example.com/a-long-name-of-a-file.pdf" });
  const copy = await open(await pdf.saveDocument());
  const { named, draw } = await show(copy);
  await draw();
  type(named("rows")[0]!, ", page 2");
  expect(await answersIn(await open(await copy.saveDocument()), "rows")).toEqual(["See https://example.com/a-long-name-of-a-file.pdf, page 2"]);
});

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

test("Rule: reopening a boxed name keeps its spaces without an edit, and typing continues from the saved name", async () => {
  const first = await open(form({ 5: widget("/FT /Tx /Ff 16777216 /MaxLen 12 /Q 2 /T (name)") }));
  const before = await show(first);
  await before.draw();
  type(before.named("name")[0]!, "MARY ANN");

  const pdf = await open(await first.saveDocument());
  const { named, draw } = await show(pdf);
  await draw();
  const field = named("name")[0]!;
  expect(field.value).toBe("MARY ANN");
  // A right-aligned name of eight letters and spaces leaves four boxes free on the left.
  expect(field.style.getPropertyValue("--comb-offset")).toBe("4");
  field.dispatchEvent(new Event("blur"));
  expect(field.value).toBe("MARY ANN");
  expect(field.style.getPropertyValue("--comb-offset")).toBe("4");
  expect(pdf.annotationStorage.size).toBe(0);
  type(field, " LEE");
  expect(field.value).toBe("MARY ANN LEE");
  expect(await answersIn(await open(await pdf.saveDocument()), "name")).toEqual(["MARY ANN LEE"]);
});

test("Rule: a boxed name keeps its space when the drawing combines an accent with its letter", async () => {
  const first = await open(form({
    5: widget("/FT /Tx /Ff 16777216 /MaxLen 12 /T (name)"),
    13: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  }));
  const before = await show(first);
  await before.draw();
  const name = "JOSE\u0301 ANN";
  type(before.named("name")[0]!, name);

  const pdf = await open(await first.saveDocument());
  const { named, draw } = await show(pdf);
  await draw();
  const field = named("name")[0]!;
  field.dispatchEvent(new Event("blur"));
  expect(pdf.annotationStorage.size).toBe(0);
  type(field, "E");
  const { bytes, missing } = await saveCheckedCopy({ pdf, reopen: (bytes) => open(bytes.slice()) });
  expect(missing).toEqual([]);
  expect(await answersIn(await open(bytes), "name")).toEqual([name + "E"]);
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
  const found = await page.getAnnotations();
  vi.spyOn(page, "getAnnotations").mockRejectedValue(new Error("Damaged page")).mockResolvedValueOnce(found);
  const layer = await startDrawing();
  await new Promise((resolve) => setTimeout(resolve));
  expect(layer.className).toBe("annotationLayer");
});

test("Rule: a form whose index can't be read shows no fields, since pdf.js can't save it, and leaves no error behind", async () => {
  const pdf = await open(formPdf());
  vi.spyOn(pdf, "getFieldObjects").mockRejectedValue(new Error("Damaged index"));
  const { pages, startDrawing } = await show(pdf);
  await new Promise((resolve) => setTimeout(resolve));
  await expect(startDrawing()).rejects.toThrow("Damaged index");
  expect(pages.querySelector("input")).toBeNull();
});

test.each([["in the form's index", [5, 6, 7]], ["in a form without an index", []]])("Rule: fields without a name %s are never taken for copies of one another", async (_, listed) => {
  const pdf = await open(form({
    1: indexOf(...listed),
    2: twoPages,
    3: pageOf(5, 6, 7),
    5: widget("/FT /Tx /V (one)"),
    6: widget("/FT /Tx /V (two)"),
    7: widget("/FT /Btn /AS /yes /AP << /N << /yes 4 0 R /Off 4 0 R >> >>"),
    15: pageOf(16),
    16: widget("/FT /Tx /V (three)"),
  }));
  const { named, draw } = await show(pdf);
  await draw();
  type(named("")[0]!, " more");
  await draw();
  await draw(2, true);
  expect(named("").map(({ type, value, checked }) => type === "text" ? value : checked)).toEqual(["one more", "two", true, "three"]);
  expect(await answersIn(await open(await pdf.saveDocument()), "")).toEqual(["one more", "two", "yes", "three"]);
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
  // This copy has kept an answer of its own by now.
  const [half, undrawn] = named("half");
  undrawn!.remove();
  type(half!, " Done");
  expect(pdf.annotationStorage.getRawValue(undrawn!.dataset.elementId!)).toMatchObject({ value: "first words, then more! Done" });
  await draw();
  expect(named("half").map(({ value }) => value)).toEqual(["first words, then more! Done", "first words, then more! Done"]);
});

test("Rule: a copy on another page that the form's index leaves out has the last answer once its page is drawn", async () => {
  const pdf = await open(form({ 1: indexOf(5, 14), 2: twoPages, 3: pageOf(5, 14), 15: pageOf(16, 17), 16: widget("/FT /Tx /T (person[0]) /V (Ada)"), 17: widget("/FT /Ch /T (city) /V (Oslo) /Opt [(Oslo) (Bergen)]") }));
  const { named, draw } = await show(pdf);
  await draw();
  type(named("person[0]")[0]!, " Lovelace");
  const city = named<HTMLSelectElement>("city")[0]!;
  city.value = "Bergen";
  city.dispatchEvent(new Event("input", { bubbles: true }));
  await draw(2);
  expect([named("person[0]")[0]!.value, named<HTMLSelectElement>("city")[0]!.value]).toEqual(["Ada Lovelace", "Bergen"]);
  expect(await answersIn(await open(await pdf.saveDocument()), "person[0]", "city")).toEqual(["Ada Lovelace", ["Bergen"], "Ada Lovelace", ["Bergen"]]);
});

test.each(["large", "small"])("Rule: a choice among round buttons is never taken for the answer of the others, whose value here is %s", async (on) => {
  const pdf = await open(form({ 9: "<< /FT /Btn /Ff 32768 /T (size) /Kids [10 0 R 11 0 R] >>", 10: button({ field: size, on: "small" }), 11: button({ field: size, on }) }));
  const { named, draw } = await show(pdf);
  await draw();
  const [chosen, other] = named("size");
  chosen!.checked = true;
  for (const event of ["input", "change", "input"]) chosen!.dispatchEvent(new Event(event, { bubbles: true }));
  await draw();
  expect(named("size").map(({ checked }) => checked)).toEqual([true, false]);
  expect(pdf.annotationStorage.getRawValue(other!.dataset.elementId!)).toMatchObject({ value: false });
});

test("Rule: a choice among round buttons that the person went back to is the saved PDF's answer, also where the form's index leaves the group out", async () => {
  const before = await open(formPdf());
  const shown = await show(before);
  await shown.draw();
  choose(shown.named("unlisted round")[0]!);
  const file = await before.saveDocument();
  // The other button can be on a page that isn't drawn any more.
  for (const isGone of [false, true]) {
    const pdf = await open(file.slice());
    const { named, draw } = await show(pdf);
    await draw();
    const [first, other] = named("unlisted round");
    choose(other!);
    // Or the saved PDF would show both as chosen.
    expect(pdf.annotationStorage.getRawValue(first!.dataset.elementId!)).toMatchObject({ value: false });
    if (isGone) other!.remove();
    choose(first!);
    expect(await answersIn(await open(await pdf.saveDocument()), "unlisted round")).toEqual(["a", "a"]);
  }
});

test.each([["this one", [5, 9]], ["all of them", [5]]])("Rule: a choice among round buttons stays when another page is drawn whose button is on in the PDF, where the form's index leaves out %s", async (_, listed) => {
  const pdf = await open(form({
    1: indexOf(...listed),
    2: twoPages,
    3: pageOf(10),
    9: "<< /FT /Btn /Ff 32768 /T (size) /V /large /DV /large /Kids [10 0 R] >>",
    10: button({ field: size, on: "small" }),
    11: button({ field: size, on: "large", state: "large" }),
    15: pageOf(11),
  }));
  const { named, draw } = await show(pdf);
  await draw();
  choose(named("size")[0]!);
  // Both pages can be in view.
  await draw(2, true);
  expect(named("size").map(({ checked }) => checked)).toEqual([true, false]);
  await draw(2);
  expect(named("size").map(({ checked }) => checked)).toEqual([false]);
  expect(await answersIn(await open(await pdf.saveDocument()), "size")).toEqual(["small", "small"]);
});

test("Rule: check boxes that are one answer follow each other, also those that the form's index leaves out", async () => {
  const pdf = await open(form({
    2: twoPages,
    3: pageOf(7, 8),
    15: pageOf(16, 17),
    16: button({ field: answer, on: "yes", state: "yes" }),
    17: button({ field: answer, on: "no" }),
  }));
  const { named, draw } = await show(pdf);
  const boxes = () => named("answer").map(({ checked }) => checked);
  await draw();
  choose(named("answer")[1]!);
  expect(boxes()).toEqual([false, true]);
  await draw(2, true);
  expect(boxes()).toEqual([false, true, false, true]);
  choose(named("answer")[2]!);
  expect(boxes()).toEqual([true, false, true, false]);
  // The first page isn't drawn any more.
  await draw(2);
  choose(named("answer")[0]!, false);
  await draw();
  expect(boxes()).toEqual([false, false]);
  choose(named("answer")[0]!);
  expect(await answersIn(await open(await pdf.saveDocument()), "answer")).toEqual(["yes", "Off", "yes", "Off"]);
});

test("Rule: round buttons without a name can't be chosen, since they don't say which are one question, and keep the PDF's answers", async () => {
  const pdf = await open(form({
    1: indexOf(5, 9, 15),
    3: pageOf(5, 10, 11, 16),
    9: "<< /FT /Btn /Ff 32768 /V /small /Kids [10 0 R 11 0 R] >>",
    15: "<< /FT /Btn /Ff 32768 /V /blue /Kids [16 0 R] >>",
    16: button({ field: 15, on: "blue", state: "blue" }),
  }));
  const { named, draw } = await show(pdf);
  await draw();
  expect(named("").map(({ checked, disabled, title }) => [checked, disabled, title])).toEqual([true, false, true].map((isOn) => [isOn, true, cannotSave]));
  // Looking at a page changes nothing.
  expect(pdf.annotationStorage.size).toBe(0);
  type(named("person[0]")[0]!, " Lovelace");
  expect(await answersIn(await open(await pdf.saveDocument()), "person[0]", "")).toEqual(["Ada Lovelace", "small", "small", "blue"]);
});

test("Rule: the PDF's own Reset button does nothing yet, so that no page shows another answer than the copy holds, and it says so", async () => {
  const link = "<< /Type /Annot /Subtype /Link /Rect [10 70 190 90] /A << /S /URI /URI (https://example.com/) >> >>";
  const pdf = await open(form({ 3: pageOf(5, 7, 8, 10, 11, 12, 14, 16, 17), 16: link, 14: widget("/FT /Tx /Ff 1 /T (total) /V (125.00) /DV (0.00) /AP << /N 4 0 R >>"), 17: resetButton }));
  const { pages, named, draw } = await show(pdf);
  const said = vi.fn();
  pages.addEventListener("cannotreset", said);
  await draw();
  type(named("person[0]")[0]!, " Lovelace");
  choose(named("order.size[0]")[1]!);
  const [other, reset] = pages.querySelectorAll("a");
  other!.dispatchEvent(new Event("click"));
  expect(said).not.toHaveBeenCalled();
  reset!.click();
  expect(said).toHaveBeenCalledTimes(1);
  expect([named("person[0]")[0]!.value, named("order.size[0]")[1]!.checked]).toEqual(["Ada Lovelace", true]);
  expect(await answersIn(await open(await pdf.saveDocument()), "person[0]", "order.size[0]", "days", "total")).toEqual(["Ada Lovelace", "large", "large", ["Mon", "Tue"], "125.00"]);
});

test("Rule: a read-only copy of a field shows its new answer, not the picture that pdf.js has drawn of the old one", async () => {
  const pdf = await open(form({
    1: indexOf(5),
    3: pageOf(6, 7),
    5: "<< /FT /Tx /T (name) /V (Ada) /Kids [6 0 R 7 0 R] >>",
    6: widget("/Parent 5 0 R"),
    7: widget("/Parent 5 0 R /Ff 1 /AP << /N 4 0 R >>"),
  }));
  const { named, draw } = await show(pdf);
  await draw();
  const [name, copy] = named("name");
  // pdf.js's styles hide the picture and show the field itself when its box says that it was changed.
  const showsPicture = () => copy!.closest(".hasOwnCanvas:not(.sandboxModified)") !== null;
  expect(showsPicture()).toBe(true);
  type(name!, " Lovelace");
  expect([copy!.value, showsPicture()]).toEqual(["Ada Lovelace", false]);
});

test("Rule: a field has a name for screen readers: the PDF's own, the form's words for it, or the last part of its field name, and a round button says what it stands for", async () => {
  const round = (field: number, on: string, words: string) => widget(`/Parent ${field} 0 R /TU (${words}) /AS /Off /AP << /N << /${on} 4 0 R /Off 4 0 R >> >>`);
  const { named, startDrawing, draw } = await show(await open(form({
    1: indexOf(5, 6, 9, 12, 14, 15),
    3: pageOf(5, 7, 8, 10, 11, 12, 14, 16, 17),
    15: "<< /FT /Btn /Ff 32768 /T (time) /Kids [16 0 R 17 0 R] >>",
    12: widget("/FT /Ch /Ff 2097152 /T (order.days) /TU ( ) /Opt [(Mon) (Tue)]"),
    16: round(15, "no", "Yes or no"),
    17: round(15, "noon", "Noon"),
  })));
  const layer = await startDrawing();
  // pdf.js reads a text field's name in a tagged PDF itself.
  named("person[0]")[0]!.setAttribute("aria-label", "Name of the child");
  await vi.waitFor(() => expect(layer.className).toBe("annotationLayer is-ready"));
  expect([...layer.querySelectorAll("input, select")].map((field) => field.getAttribute("aria-label"))).toEqual([
    "Name of the child", "answer", "answer", "size: small", "size: large", "days", "city", "Yes or no: no", "Noon",
  ]);
  await draw();
  expect(named("person[0]")[0]!.getAttribute("aria-label")).toBe("Full name");
});

test("Rule: a list shows no choice until there is one, also when it has only one", async () => {
  const pdf = await open(form({
    1: indexOf(5, 12, 14, 17),
    3: pageOf(5, 12, 14, 17),
    5: widget("/FT /Ch /T (city) /Opt [(Oslo)]"),
    12: widget("/FT /Ch /T (country) /V (Norway) /Opt [(Norway)]"),
    14: widget("/FT /Ch /T (day) /V (Mon) /Opt [(Mon) (Tue)]"),
    17: widget("/FT /Ch /V (Mon) /Opt [(Mon) (Tue)]"),
  }));
  const { named, draw } = await show(pdf);
  await draw();
  const names = ["city", "country", "day", ""];
  const chosen = () => names.map((name) => named<HTMLSelectElement>(name)[0]!.value);
  expect(chosen()).toEqual(["", "Norway", "Mon", "Mon"]);
  // A choice can be taken away again.
  for (const name of ["day", ""]) {
    const list = named<HTMLSelectElement>(name)[0]!;
    list.selectedIndex = -1;
    list.dispatchEvent(new Event("input", { bubbles: true }));
  }
  await draw();
  expect(chosen()).toEqual(["", "Norway", "", ""]);
  expect(await answersIn(await open(await pdf.saveDocument()), ...names)).toEqual([[], ["Norway"], [""], [""]]);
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
  expect(await answersIn(saved, "list", "several")).toEqual([["10"], ["10"], ["a", "b"]]);
  expect(await answersIn(saved, "unlisted")).toEqual([["3"], ["3"]]);
});
