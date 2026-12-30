import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** What a page shows and a saved copy doesn't hold: the answer in a field, by its name, or something added to the page. */
export interface MissingFromCopy { pageNumber: number; field: string | null }

export interface SavedCopy {
  bytes: Uint8Array;
  missing: readonly MissingFromCopy[];
  /** Whether Adobe's programs show the answers from before in the copy, not the new ones. */
  hasOldAnswers: boolean;
  /** Whether the form had a second set of answers, with more than blanks and zeros in it, that the copy leaves out. */
  leavesOutAnswers: boolean;
}

/** What pdf.js reads from a file about one field or mark. */
interface InFile {
  id: string;
  /** With the names of the groups it's in. */
  fieldName?: string;
  /** The field's name for people, which not every form gives. */
  alternativeText?: string;
  fieldValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  exportValue?: string;
  /** None when the file doesn't say what the button looks like. */
  buttonValue?: string | null;
}

/** What pdf.js is given to save: an answer has a value, something added to a page has that page. */
interface ToSave { value?: unknown; pageIndex?: number }

type Pages = readonly (readonly InFile[])[];

// Until January marks are checked by count and unnamed fields are compared together.
const countUnnamed = (page: readonly InFile[]) => page.filter(({ fieldName }) => !fieldName).length;

async function readPages(pdf: PDFDocumentProxy): Promise<Pages> {
  // A page can be damaged in a way that hides its fields and marks, and pdf.js still saves the others.
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => (await pdf.getPage(index + 1)).getAnnotations().catch(() => [])));
}

/** An unchecked button can go from an empty XFA answer to the form's "Off" without changing on the page. */
function pageAnswer({ checkBox, radioButton, fieldValue, exportValue, buttonValue }: InFile): unknown {
  if (checkBox) return fieldValue === exportValue;
  if (radioButton) return buttonValue !== null && fieldValue === buttonValue;
  return fieldValue;
}

/** One choice of a list comes alone or in a list, and none as null, an empty text or an empty list.
 * Empty and shared export values need the choice's index to tell them apart, deferred to January. */
function answerKey(answer: unknown, fieldName?: string, option?: readonly [string, string | null | undefined]): string {
  return JSON.stringify([fieldName, option ?? null, [answer].flat().filter((choice) => choice !== null && choice !== "")]);
}

const namedAnswer = (field: InFile) => answerKey(pageAnswer(field), field.fieldName);
const optionOf = ({ checkBox, radioButton, exportValue, buttonValue }: InFile): readonly [string, string | null | undefined] | undefined =>
  checkBox ? ["check", exportValue] : radioButton ? ["radio", buttonValue] : undefined;
const untouchedAnswer = (field: InFile) => answerKey(pageAnswer(field), field.fieldName, optionOf(field));

/** What people call a field: the name the form gives it for them, or the last part of its own. */
export const nameOf = ({ alternativeText, fieldName = "" }: Pick<InFile, "alternativeText" | "fieldName">): string => alternativeText?.trim() || fieldName.split(".").at(-1)!.replace(/\[\d+\]$/, "");

/** What the pages showed, with what was given to save, and the copy's pages don't. Something added to a page has no field. */
function findMissing({ original, copy, given }: { original: Pages; copy: Pages; given: ReadonlyMap<string, ToSave> }): readonly MissingFromCopy[] {
  const fields = original.flat();
  const answered = new Set(fields.filter(({ id }) => given.has(id)).map(({ fieldName }) => fieldName));
  // Round buttons have one answer between them: the value of the one that is on. Those that share it are on together in a file.
  // A button that pdf.js doesn't know as one of them can still say what was chosen before, so the given ones have the last word.
  // Buttons without a name can belong to different questions.
  const chosen = new Map(fields
    .filter((field) => field.fieldName && field.radioButton && (given.get(field.id)?.value ?? pageAnswer(field)))
    .sort((one, other) => Number(given.has(one.id)) - Number(given.has(other.id)))
    .map(({ fieldName, buttonValue }) => [fieldName, buttonValue]));

  function isInCopy(field: InFile, saved: InFile | undefined, savedAnswers: ReadonlySet<string>): boolean {
    const { id, fieldName, radioButton, buttonValue } = field;
    // An untouched field can change number. Its name, option and answer must still be on the same page.
    if (!answered.has(fieldName)) {
      if (saved) return untouchedAnswer(field) === untouchedAnswer(saved);
      return !fieldName || savedAnswers.has(untouchedAnswer(field));
    }
    const value = given.get(id)?.value;
    if (value === undefined || buttonValue === null) return true;
    if (!saved) return false;
    if (radioButton && !value && chosen.has(fieldName)) return saved.fieldValue === chosen.get(fieldName);
    return answerKey(value, fieldName) === namedAnswer(saved);
  }

  return original.flatMap((onPage, index) => {
    const pageNumber = index + 1;
    const page = copy[index]!;
    const saved = new Map(page.map((field) => [field.id, field]));
    const savedAnswers = new Set(page.map(untouchedAnswer));
    const added = [...given.values()].filter(({ pageIndex }) => pageIndex === index);
    // The buttons of one field on a page are one answer.
    const missing = onPage.filter((field) => !isInCopy(field, saved.get(field.id), savedAnswers));
    const lost = new Map(missing.map((field) => [field.fieldName, { pageNumber, field: nameOf(field) }]));
    const lostMark = countUnnamed(page) < countUnnamed(onPage) + added.length;
    return [...lost.values(), ...lostMark ? [{ pageNumber, field: null }] : []];
  });
}

/** The worker reports what the form keeps for Adobe's programs. See patches/. */
async function formInfo(pdf: PDFDocumentProxy) {
  return (await pdf.getMetadata().catch(() => null))?.info as { IsXFAPresent?: boolean; HasXFAAnswers?: boolean } | undefined;
}

/**
 * Makes a copy with the answers and marks, opens it again and looks for every one of them, also for the answers nobody
 * touched, since pdf.js can lose one without a word: it goes on when a single field fails. What isn't there is named.
 */
export async function saveCheckedCopy({ pdf, reopen }: {
  pdf: PDFDocumentProxy;
  reopen: (bytes: Uint8Array) => Promise<PDFDocumentProxy>;
}): Promise<SavedCopy> {
  // Removing the second set can be the only change in a copy.
  const info = formInfo(pdf);
  if (!pdf.annotationStorage.size && !(await info)?.IsXFAPresent) {
    return { bytes: await pdf.getData(), missing: [], hasOldAnswers: false, leavesOutAnswers: false };
  }
  // Typing goes on meanwhile, and pdf.js changes an answer it already keeps in place.
  const { map } = pdf.annotationStorage.serializable;
  const given = new Map([...(map ?? [])].map(([id, entry]): [string, ToSave] => [id, { ...entry }]));
  const bytes = await pdf.saveDocument();
  const copy = await reopen(bytes);
  try {
    const [original, saved, originalInfo, copyInfo] = await Promise.all([readPages(pdf), readPages(copy), info, formInfo(copy)]);
    const before = new Map(original.flat().map((field) => [field.id, answerKey(pageAnswer(field))]));
    const hasNewAnswers = saved.flat().some((field) => before.has(field.id) && before.get(field.id) !== answerKey(pageAnswer(field)));
    return {
      bytes,
      missing: findMissing({ original, copy: saved, given }),
      hasOldAnswers: hasNewAnswers && copyInfo?.IsXFAPresent === true,
      leavesOutAnswers: originalInfo?.HasXFAAnswers === true && copyInfo?.IsXFAPresent === false,
    };
  } finally {
    await copy.loadingTask.destroy();
  }
}
