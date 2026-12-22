import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { EventBus } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "./fields.css";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** What decides whether pdf.js can save an answer in a field. */
interface FieldInFile { id: string; password?: boolean; radioButton?: boolean; buttonValue?: string | null }

/**
 * pdf.js writes an answer to its field's own number in the file, which some broken forms leave out, and a round button's
 * under the name of its "on" look. It never writes a password. An answer in such a field would be missing from the copy.
 */
const canSave = ({ id, password, radioButton, buttonValue }: FieldInFile) =>
  /^\d+R/.test(id) && !password && !(radioButton && (buttonValue ?? null) === null);

function showAnswer(field: Field, answer: unknown): void {
  if (field instanceof HTMLSelectElement) {
    if (answer === undefined) return;
    const isChosen = (option: string) => Array.isArray(answer) ? answer.includes(option) : answer === option;
    for (const option of field.options) option.selected = isChosen(option.value);
  } else if (typeof answer === "string") {
    field.value = answer;
    // This makes pdf.js forget the file's words, which it would put back when the person leaves the field, also where it
    // has shown the answer already, for a copy. The event reaches nothing but the field, because nothing was edited.
    field.dispatchEvent(new Event("input"));
  }
}

/** Keeps a form's answers as the person gave them, where pdf.js alone would show old ones or lose some. */
export function keepAnswers({ pdf, eventBus, pages, cannotSave, signal }: {
  pdf: PDFDocumentProxy;
  eventBus: EventBus;
  pages: HTMLElement;
  /** Why a field can't be filled in. */
  cannotSave: string;
  signal: AbortSignal;
}): void {
  const { annotationStorage: answers } = pdf;
  const answerIn = ({ dataset }: Field) => (answers.getRawValue(dataset.elementId!) as { value?: unknown } | undefined)?.value;
  let fieldsByName: Awaited<ReturnType<PDFDocumentProxy["getFieldObjects"]>> = null;
  // pdf.js's viewer waits for the same answer before it draws a field.
  pdf.getFieldObjects().then((found) => { fieldsByName = found; }, () => {});
  /** The field and its copies on every page, as the form's own index lists them. */
  const listed = (name: string) => (fieldsByName?.get(name) ?? []) as FieldInFile[];
  /** The last answer by its field's name, for copies that broken forms leave out of the index. */
  const given = new Map<string, unknown>();

  eventBus.on("annotationlayerrendered", async ({ source: { div, pdfPage } }: { source: { div: HTMLElement; pdfPage: PDFPageProxy } }) => {
    const found = await pdfPage.getAnnotations().catch(() => null) as FieldInFile[] | null;
    // The page is damaged and shows no fields, or the PDF was closed meanwhile.
    if (!found) return;
    const inFile = new Map(found.map((field) => [field.id, field]));
    for (const field of div.querySelectorAll<Field>(":is(input, select, textarea)[data-element-id]")) {
      const { name } = field;
      const id = field.dataset.elementId!;
      if (!canSave(inFile.get(id) ?? { id })) {
        field.disabled = true;
        field.title = cannotSave;
        continue;
      }
      if (given.has(name) && !listed(name).some((copy) => copy.id === id)) answers.setValue(id, { value: given.get(name) });
      // When a page comes back into view, pdf.js shows a text field's words from the file, and in a list every choice whose
      // name is a part of the chosen one's.
      showAnswer(field, answerIn(field));
    }
    div.querySelector(".annotationLayer")?.classList.add("is-ready");
  }, { signal });

  // A PDF holds one answer for all the copies of a field.
  pages.addEventListener("input", (event) => {
    const field = event.target as Field;
    const { elementId } = field.dataset;
    // Fields without a name aren't copies of one another.
    if (!elementId || !field.name || field.type === "checkbox" || field.type === "radio") return;
    const value = answerIn(field);
    given.set(field.name, value);
    const copies = [...pages.querySelectorAll<Field>("[data-element-id]")].filter((copy) => copy !== field && copy.name === field.name);
    if (!(field instanceof HTMLSelectElement)) {
      // pdf.js gives text to the copies in the index, but each would go back to the file's words once the person passes
      // through it. The event makes it forget those.
      for (const copy of copies) { copy.value = field.value; copy.dispatchEvent(new Event("input")); }
      return;
    }
    // For a list it keeps an answer for each copy, and saves the last.
    const everywhere = [...listed(field.name).map(({ id }) => id), ...copies.map(({ dataset }) => dataset.elementId!)];
    for (const id of everywhere) answers.setValue(id, { value });
    for (const copy of copies) showAnswer(copy, value);
  }, { signal });
}
