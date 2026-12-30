import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { EventBus } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { nameOf } from "../document/checked-copy.ts";
import "./fields.css";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** What a page of the PDF says of one of its fields, or of a button that isn't one. */
interface FieldInFile {
  id: string;
  fieldName?: string;
  /** Its name for people. */
  alternativeText?: string;
  password?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  buttonValue?: string | null;
  exportValue?: string;
  fieldValue?: unknown;
  /** Whether each letter of its answer stands in a box of its own. */
  comb?: boolean;
  /** Only the form's own Reset button has it. */
  resetForm?: object;
}

/** A field as pdf.js lists it, or what holds its copies together. */
interface ListedField { id: string; exportValues?: unknown }

/**
 * pdf.js writes an answer to its field's own number in the file, which some broken forms leave out, and a round button's
 * under the name of its "on" look. It never writes a password. An answer in such a field would be missing from the copy.
 * Round buttons without a name don't say which of them are one question.
 */
const canSave = ({ id, fieldName, password, radioButton, buttonValue }: FieldInFile) =>
  /^\d+R/.test(id) && !password && !(radioButton && (!fieldName || (buttonValue ?? null) === null));

const isBox = (field: Field): field is HTMLInputElement => field.type === "checkbox" || field.type === "radio";

/**
 * Gives a field its name for screen readers. pdf.js does it only in a tagged PDF, and there its own name, which can come
 * later, takes this one's place. Round buttons often have only the name of their question, so each says what it stands for.
 */
function nameForScreenReaders(field: Field, own: FieldInFile): void {
  if (field.hasAttribute("aria-label")) return;
  const name = nameOf(own);
  const option = own.radioButton ? own.buttonValue ?? "" : "";
  const saysOption = ` ${name} `.toLowerCase().includes(` ${option} `.toLowerCase());
  const full = [name, saysOption ? "" : option].filter(Boolean).join(": ");
  if (full) field.setAttribute("aria-label", full);
}

function showAnswer(field: Field, answer: unknown): void {
  if (answer === undefined) return;
  if (field instanceof HTMLSelectElement) {
    const isChosen = (option: string) => Array.isArray(answer) ? answer.includes(option) : answer === option;
    // A dropdown takes its first choice by itself when it has no other, unless it's told to show none.
    field.selectedIndex = -1;
    for (const option of field.options) if (isChosen(option.value)) option.selected = true;
  } else if (isBox(field)) {
    field.checked = answer === true;
  } else if (typeof answer === "string") {
    field.value = answer;
    // What a page shows of a read-only field is a picture from the file. With this class pdf.js's styles show the field instead.
    field.parentElement?.classList.add("sandboxModified");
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
  const answerOf = (id: string) => (answers.getRawValue(id) as { value?: unknown } | undefined)?.value;
  const drawnFields = (within: HTMLElement) => [...within.querySelectorAll<Field>(":is(input, select, textarea)[data-element-id]")];

  /** The form's own index: each field with its copies on every page. Those that a broken form leaves out join once they are drawn. */
  const fieldsByName = new Map<string, ListedField[]>();
  const copiesOf = (name: string) => fieldsByName.get(name) ?? [];
  const index = pdf.getFieldObjects().then((found) => {
    for (const [name, fields] of found ?? []) fieldsByName.set(name, fields as ListedField[]);
    // pdf.js gets an empty one. It would take all fields without a name for copies of one another, and a button that is on in
    // the PDF would take the person's choice back as soon as it's drawn. After the form's own Reset, which finds no fields in an
    // empty one and does nothing, the pages wouldn't always show what a copy holds.
    return new Map();
  });
  // The viewer waits for it before it draws a field. Without one it would look for copies by itself. When it can't be read,
  // the viewer draws no fields, which is right: pdf.js couldn't save them.
  pdf.getFieldObjects = () => index;
  index.catch(() => {});

  /** Adds a field to the index, with the answer that its copies have now. */
  function join({ id, fieldName: name = "", checkBox, radioButton, exportValue: exportValues }: FieldInFile): void {
    const answered = name ? copiesOf(name).filter((copy) => answerOf(copy.id) !== undefined) : [];
    fieldsByName.set(name, [...copiesOf(name), { id, exportValues }]);
    if (!answered[0]) return;
    // Among round buttons the person has chosen another one.
    const isOn = !radioButton && answered.some((copy) => answerOf(copy.id) === true && copy.exportValues === exportValues);
    answers.setValue(id, { value: radioButton || checkBox ? isOn : answerOf(answered[0].id) });
  }

  function showCopies(name: string, except?: Field): void {
    for (const field of drawnFields(pages)) if (field !== except && field.name === name) showAnswer(field, answerOf(field.dataset.elementId!));
  }

  /** pdf.js strips spaces from boxed text on drawing it and again on blur until the first edit. */
  function keepSpaces(field: Field, id: string, original: string): void {
    // The drawing can combine accents with their letters. Compare in NFC but keep the exact answer for editing.
    if (field.value === original || !/\s/.test(original)) return;
    if (field.value.normalize("NFC") !== original.normalize("NFC").replaceAll(/\s+/g, "")) return;
    function showWithSpaces(): void {
      if (answerOf(id) !== undefined) return;
      field.value = original;
      // Ask pdf.js to realign the letters in their boxes. An input event would count as an edit.
      field.dispatchEvent(new Event("updatefromsandbox"));
    }
    showWithSpaces();
    field.addEventListener("blur", showWithSpaces);
  }

  /** Until January the reader's notice that Reset does nothing replaces any earlier warning. */
  function tellOfReset({ currentTarget }: Event): void {
    currentTarget!.dispatchEvent(new Event("cannotreset", { bubbles: true }));
  }

  eventBus.on("annotationlayerrendered", async ({ source: { div, pdfPage } }: { source: { div: HTMLElement; pdfPage: PDFPageProxy } }) => {
    const found = await pdfPage.getAnnotations().catch(() => null) as FieldInFile[] | null;
    // The page is damaged and shows no fields, or the PDF was closed meanwhile.
    if (!found) return;
    const inFile = new Map(found.map((field) => [field.id, field]));
    for (const { id, resetForm } of found) if (resetForm) div.querySelector(`[data-annotation-id="${id}"] a`)?.addEventListener("click", tellOfReset);
    for (const field of drawnFields(div)) {
      const { name } = field;
      const id = field.dataset.elementId!;
      const own = inFile.get(id) ?? { id };
      nameForScreenReaders(field, own);
      if (!canSave(own)) {
        field.disabled = true;
        field.title = cannotSave;
        continue;
      }
      if (!copiesOf(name).some((copy) => copy.id === id)) {
        join(own);
        // A round button that is on in the PDF has just put out the one that was chosen, also on another page.
        if (field.type === "radio") showCopies(name);
      }
      // When a page comes back into view, pdf.js shows a text field's words from the file, and in a list every choice whose
      // name is a part of the chosen one's. A list with a single choice shows it as chosen, also when the file has no answer.
      const answer = answerOf(id);
      showAnswer(field, answer === undefined && field instanceof HTMLSelectElement ? own.fieldValue : answer);
      if (answer === undefined && own.comb && typeof own.fieldValue === "string") keepSpaces(field, id, own.fieldValue);
    }
    div.querySelector(".annotationLayer")?.classList.add("is-ready");
  }, { signal });

  // A PDF holds one answer for all the copies of a field.
  pages.addEventListener("input", (event) => {
    const field = event.target as Field;
    const { elementId } = field.dataset;
    if (!elementId) return;
    // Fields without a name aren't copies of one another.
    const copies = copiesOf(field.name).filter(({ id }) => field.name || id === elementId);
    const own = copies.find(({ id }) => id === elementId);
    const isOn = (copy: ListedField) => field.type === "radio" ? copy === own : copy.exportValues === own?.exportValues;
    // January's list work separates same-name checkboxes from lists and empty export values from cleared choices.
    // pdf.js gives null for a list whose choice was taken away, and then can't draw the page's fields again.
    for (const copy of copies) answers.setValue(copy.id, { value: isBox(field) ? field.checked && isOn(copy) : answerOf(elementId) ?? "" });
    // Without this, each text would go back to the file's words once the person passes through it.
    showCopies(field.name, field);
  }, { signal });
}
