// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { SavedCopy } from "../document/checked-copy.ts";
import { InvalidPdfError, PdfPasswordRequiredError } from "../document/pdf-errors.ts";
import { DEFAULT_MAX_PDF_BYTES, openPdfDocument, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import type { SaveFile, ShareFile } from "../local-download/hand-over.ts";
import { bootApp } from "../main.ts";
import { showPages, type PageViewState } from "../viewer/page-view.ts";
import { words } from "../words.ts";
import type { CloseAnswer } from "./close-dialog.ts";
import { createReader } from "./reader.ts";

// pdf.js's viewer needs a real layout, so the browser check covers it; these tests cover what the reader does around it.
vi.mock("../viewer/page-view.ts", () => ({ showPages: vi.fn() }));
vi.mock("../document/pdf-loader.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("../document/pdf-loader.ts")>(),
  openPdfDocument: vi.fn(),
}));

const pdfFile = (name = "lease.pdf") => new File(["%PDF-1.7"], name, { type: "application/pdf" });

function fakeDocument(pageCount = 3) {
  return {
    pageCount,
    saveCopy: vi.fn(async (): Promise<SavedCopy> => ({ ...whole, bytes: new Uint8Array([1, 2, 3]) })),
    findDamagedPage: vi.fn(async (): Promise<number | null> => null),
    destroy: vi.fn(async () => {}),
  } as unknown as LoadedPdfDocument & Record<"saveCopy" | "findDamagedPage" | "destroy", ReturnType<typeof vi.fn>>;
}

function fakeView() {
  const state: PageViewState = { currentPage: 1, zoom: 1 };
  let report: (state: PageViewState) => void = () => {};
  const view = {
    /** What the person does on the pages. */
    edit: () => {},
    pageCount: 3,
    getState: () => state,
    goToPage: vi.fn((page: number) => { state.currentPage = page; report(state); }),
    setZoom: vi.fn((zoom: unknown) => { if (typeof zoom === "number") state.zoom = zoom; report(state); }),
    focus: vi.fn(),
    marks: { getState: () => ({ tool: null, canUndo: false, canRedo: false }), setTool: vi.fn(), addInView: vi.fn(), restyleSelected: vi.fn(), undo: vi.fn(), redo: vi.fn(), finishEditing: vi.fn() },
    destroy: vi.fn(),
  };
  vi.mocked(showPages).mockImplementation(({ onChange, onEdited }) => { report = onChange; view.edit = onEdited; onChange(state); return view; });
  return view;
}

const whole: SavedCopy = { bytes: new Uint8Array([1]), missing: [], hasOldAnswers: false, leavesOutAnswers: false };
const partial: SavedCopy = { ...whole, bytes: new Uint8Array([2]), missing: [{ pageNumber: 1, field: "City" }] };
const old: SavedCopy = { ...whole, bytes: new Uint8Array([3]), hasOldAnswers: true };

let container: HTMLElement;
let fillAndSign: HTMLElement;
beforeEach(() => {
  container = document.createElement("main");
  fillAndSign = document.createElement("section");
  document.body.append(container, fillAndSign);
});
const signatures = { list: () => [], keep: async () => null, remove: async () => true };
const save = vi.fn<SaveFile>(async () => "saved");
function makeReader(share: ShareFile | null = null) {
  const reader = createReader({ container, fillAndSign, signatures, save, share, now: () => new Date(2026, 11, 21) });
  // It asks before the window closes for as long as its PDF is open.
  onTestFinished(() => reader.close());
  return reader;
}
afterEach(() => {
  document.body.replaceChildren();
  vi.resetAllMocks();
});

const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const textButton = (label: string, parent: ParentNode = container) =>
  [...parent.querySelectorAll("button")].find((item) => item.textContent === label);
const saveButton = () => textButton("Save PDF")!;
const shareButton = () => textButton("Share")!;

test("Rule: an opened PDF shows its pages with working page and zoom controls", async () => {
  const view = fakeView();
  vi.mocked(openPdfDocument).mockResolvedValue(fakeDocument());
  const reader = makeReader();

  expect(await reader.open(pdfFile())).toEqual({ status: "open" });
  expect(view.focus).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain(words.reader.pageCount(3));
  expect(button(words.reader.previousPage).disabled).toBe(true);

  button(words.reader.nextPage).click();
  expect(view.goToPage).toHaveBeenLastCalledWith(2);
  expect(button(words.reader.previousPage).disabled).toBe(false);

  const pageField = container.querySelector<HTMLInputElement>(".page-field")!;
  expect(pageField.value).toBe("2");
  pageField.focus();
  view.goToPage(1);
  expect(pageField.value).toBe("2");
  pageField.blur();
  expect(pageField.value).toBe("1");
  pageField.value = "3";
  pageField.dispatchEvent(new Event("change"));
  expect(view.goToPage).toHaveBeenLastCalledWith(3);
  expect(button(words.reader.nextPage).disabled).toBe(true);
  pageField.value = "";
  pageField.dispatchEvent(new Event("change"));
  expect(pageField.value).toBe("3");

  button(words.reader.zoomIn).click();
  expect(view.setZoom).toHaveBeenLastCalledWith(1.25);
  const zoomSelect = container.querySelector<HTMLSelectElement>(".zoom-select")!;
  expect(zoomSelect.selectedOptions[0]?.textContent).toBe("125%");
  zoomSelect.value = "fit-width";
  zoomSelect.dispatchEvent(new Event("change"));
  expect(view.setZoom).toHaveBeenLastCalledWith("fit-width");
});

test("Rule: when the person presses a form's own Reset button, the page says that it does nothing yet and how to start over", async () => {
  fakeView();
  vi.mocked(openPdfDocument).mockResolvedValue(fakeDocument());
  await makeReader().open(pdfFile());
  const problem = container.querySelector<HTMLElement>("[role=alert]")!;
  expect(problem.hidden).toBe(true);
  container.querySelector(".reader-pages")!.dispatchEvent(new Event("cannotreset"));
  expect([problem.hidden, problem.textContent]).toEqual([false, words.reader.cannotReset]);
});

test("Rule: closing destroys the pages and the document once, and leaves nothing of the PDF on screen", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  expect(fillAndSign.textContent).toContain(words.fillAndSign.tools.tick);

  reader.close();
  reader.close();
  expect(view.destroy).toHaveBeenCalledTimes(1);
  expect(pdf.destroy).toHaveBeenCalledTimes(1);
  expect(container.childElementCount).toBe(0);
  expect(fillAndSign.childElementCount).toBe(0);
});

test("Rule: a PDF that finishes loading after another was opened, or after closing, never appears", async () => {
  fakeView();
  const slow = fakeDocument();
  const quick = fakeDocument();
  let finishSlow!: (document: LoadedPdfDocument) => void;
  vi.mocked(openPdfDocument)
    .mockImplementationOnce(() => new Promise((resolve) => { finishSlow = resolve; }))
    .mockResolvedValueOnce(quick);
  const reader = makeReader();

  const first = reader.open(pdfFile("slow.pdf"));
  await vi.waitFor(() => expect(openPdfDocument).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(await reader.open(pdfFile("quick.pdf"))).toEqual({ status: "open" });
  expect(vi.mocked(openPdfDocument).mock.calls[0]![0].signal!.aborted).toBe(true);
  finishSlow(slow);
  expect(await first).toEqual({ status: "replaced" });
  expect(slow.destroy).toHaveBeenCalledTimes(1);
  expect(quick.destroy).not.toHaveBeenCalled();
  expect(showPages).toHaveBeenCalledTimes(1);
});

test("Rule: a locked PDF asks for its password, and cancelling opens nothing and says nothing went wrong", async () => {
  const view = fakeView();
  const unlocked = fakeDocument();
  vi.mocked(openPdfDocument).mockImplementation(async ({ password }) => {
    if (password === undefined) throw new PdfPasswordRequiredError();
    return unlocked;
  });
  const reader = makeReader();
  const dialog = () => vi.waitFor(() => {
    const found = document.querySelector("dialog");
    expect(found).not.toBeNull();
    return found!;
  }, { timeout: 10_000 });

  const cancelled = reader.open(pdfFile());
  [...(await dialog()).querySelectorAll("button")].find((item) => item.textContent === words.cancel)!.click();
  expect(await cancelled).toEqual({ status: "cancelled" });
  expect(container.childElementCount).toBe(0);

  const opening = reader.open(pdfFile());
  const asked = await dialog();
  asked.querySelector<HTMLInputElement>('input[type="password"]')!.value = "1990-02-03";
  asked.querySelector("form")!.requestSubmit();
  expect(await opening).toEqual({ status: "open" });
  expect(openPdfDocument).toHaveBeenLastCalledWith(expect.objectContaining({ password: "1990-02-03" }));
  expect(view.focus).toHaveBeenCalledTimes(1);

  const left = reader.open(pdfFile());
  await dialog();
  reader.close();
  expect(await left).toEqual({ status: "replaced" });
  expect(document.querySelector("dialog")).toBeNull();
});

test("Rule: a file that can't be opened says why in plain words, and one too large is never read", async () => {
  const reader = makeReader();
  vi.mocked(openPdfDocument).mockRejectedValueOnce(new InvalidPdfError());
  expect(await reader.open(pdfFile())).toEqual({ status: "failed", message: "This file is empty or isn't a PDF." });

  vi.mocked(openPdfDocument).mockRejectedValueOnce(new Error("internal detail"));
  expect(await reader.open(pdfFile())).toEqual({ status: "failed", message: words.reader.openFailed });

  const large = pdfFile();
  Object.defineProperty(large, "size", { value: DEFAULT_MAX_PDF_BYTES + 1 });
  const read = vi.spyOn(large, "arrayBuffer");
  expect(await reader.open(large)).toEqual({ status: "failed", message: "This PDF is too large to open." });
  expect(read).not.toHaveBeenCalled();
  expect(container.childElementCount).toBe(0);
});

test("Rule: a PDF whose pages can't be shown is closed again, and says so", async () => {
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  vi.mocked(showPages).mockImplementation(() => { throw new Error("internal detail"); });
  const reader = makeReader();
  expect(await reader.open(pdfFile())).toEqual({ status: "failed", message: words.reader.openFailed });
  expect(pdf.destroy).toHaveBeenCalledTimes(1);
  expect(container.childElementCount).toBe(0);
});

test("Rule: Save hands over the filled copy under its own name, and a failure keeps the PDF open", async () => {
  fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reader = makeReader();
  await reader.open(pdfFile("Lease 2027.PDF"));

  saveButton().click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 10_000 });
  const file = save.mock.calls[0]![0];
  expect(file.name).toBe("Lease 2027 (filled).pdf");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

  pdf.saveCopy.mockRejectedValueOnce(new Error("private file text"));
  saveButton().click();
  const problem = container.querySelector<HTMLElement>('[role="alert"]')!;
  await vi.waitFor(() => expect(problem.hidden).toBe(false), { timeout: 10_000 });
  expect(problem.textContent).toBe(words.reader.saveFailed);
  expect(pdf.destroy).not.toHaveBeenCalled();
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private file text");
});

test("Rule: a copy that doesn't hold everything is still handed over, and the person hears what is missing until the next try", async () => {
  fakeView();
  const pdf = fakeDocument();
  const missing = ["Name", "Date", "City", "Street", "Phone", "Email", "Fax", "Notes"].map((field, index) => ({ pageNumber: index < 6 ? 2 : 4, field }));
  pdf.saveCopy.mockResolvedValueOnce({ ...old, bytes: new Uint8Array([4]), missing });
  pdf.saveCopy.mockResolvedValueOnce({ ...partial, missing: [{ pageNumber: 3, field: null }], leavesOutAnswers: true });
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  await makeReader().open(pdfFile());
  const problem = container.querySelector<HTMLElement>('[role="alert"]')!;

  saveButton().click();
  await vi.waitFor(() => expect(problem.textContent).toContain("“Name” on page 2"), { timeout: 10_000 });
  expect(problem.textContent).toContain("“Phone” on page 2, 3 more on pages 2, 4.");
  expect(problem.textContent).toContain(words.reader.oldAnswersInCopy);
  const note = container.querySelector<HTMLElement>(".reader-note")!;
  expect(note.hidden).toBe(true);
  expect(words.reader.missingFromCopy(missing.slice(0, 6))).toContain("1 more on page 2.");
  expect(new Uint8Array(await save.mock.calls[0]![0].arrayBuffer())).toEqual(new Uint8Array([4]));
  saveButton().click();
  await vi.waitFor(() => expect(problem.textContent).toContain("something you added to page 3."), { timeout: 10_000 });
  expect(problem.nextElementSibling).toBe(note);
  expect([note.getAttribute("role"), note.hidden, note.textContent]).toEqual(["status", false, words.reader.secondSetLeftOut]);
  saveButton().click();
  expect([note.hidden, note.textContent]).toEqual([true, ""]);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(3), { timeout: 10_000 });
  expect(problem.hidden).toBe(true);
});

test("Rule: Save first ends the typing on a page, so its last words are in the copy and not a change since", async () => {
  const view = fakeView();
  const { marks } = view;
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  marks.finishEditing.mockImplementationOnce(() => { expect(pdf.saveCopy).not.toHaveBeenCalled(); view.edit(); });
  saveButton().click();
  expect(marks.finishEditing).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(await reader.mayClose()).toBe(true);
  // A move by keys that pdf.js hasn't told of yet.
  marks.finishEditing.mockImplementationOnce(() => view.edit());
  void reader.mayClose();
  expect(document.querySelector("dialog")).not.toBeNull();
});

test("Rule: a PDF with a damaged page says at once that no copy can be made of it, and says so again when Save fails", async () => {
  fakeView();
  const pdf = fakeDocument();
  pdf.findDamagedPage.mockResolvedValue(2);
  pdf.saveCopy.mockRejectedValue(new Error("damaged"));
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  vi.spyOn(console, "error").mockImplementation(() => {});
  await makeReader().open(pdfFile());
  const problem = container.querySelector<HTMLElement>('[role="alert"]')!;
  const says = () => vi.waitFor(() => expect([problem.hidden, problem.textContent]).toEqual([false, words.reader.damagedPage(2)]));
  await says();
  saveButton().click();
  expect(problem.hidden).toBe(true);
  await says();
});

test("Rule: changes that aren't in a file yet are lost only when the person says so", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reader = makeReader();
  const answer = (choice: CloseAnswer) => {
    const asked = reader.mayClose();
    [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(({ textContent }) => textContent === words.reader.close.choices[choice])!.click();
    return asked;
  };
  expect(await reader.mayClose()).toBe(true);
  await reader.open(pdfFile());
  expect(await reader.mayClose()).toBe(true);

  view.edit();
  expect(await answer("keep-working")).toBe(false);
  const escaped = reader.mayClose();
  expect(document.querySelector("dialog")!.textContent).toContain("lease.pdf");
  document.querySelector("dialog")!.close();
  expect(await escaped).toBe(false);
  expect(await answer("close")).toBe(true);
  expect(pdf.saveCopy).not.toHaveBeenCalled();

  pdf.saveCopy.mockRejectedValueOnce(new Error("no memory"));
  expect(await answer("save")).toBe(false);
  expect(container.querySelector<HTMLElement>('[role="alert"]')!.hidden).toBe(false);
  pdf.saveCopy.mockResolvedValueOnce({ ...whole, leavesOutAnswers: true });
  expect(await answer("save")).toBe(true);
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("");
  expect(container.querySelector(".reader-note")!.textContent).toBe(words.reader.secondSetLeftOut);
  expect(save).toHaveBeenCalledTimes(1);
  // They are in a file now.
  expect(await reader.mayClose()).toBe(true);

  view.edit();
  reader.close();
  // The next PDF isn't asked about the last one's changes.
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: the browser asks before a tab with such changes closes or reloads, even when they came during a save", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(asks()).toBe(false);
  view.edit();
  expect(asks()).toBe(true);

  let finishSaving!: (copy: SavedCopy) => void;
  pdf.saveCopy.mockImplementationOnce(() => new Promise((resolve) => { finishSaving = resolve; }));
  saveButton().click();
  view.edit();
  finishSaving(whole);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(asks()).toBe(true);
  saveButton().click();
  await vi.waitFor(() => expect(asks()).toBe(false), { timeout: 10_000 });
  // Another copy of the same, not handed over yet.
  pdf.saveCopy.mockImplementationOnce(() => new Promise((resolve) => { finishSaving = resolve; }));
  saveButton().click();
  expect(asks()).toBe(true);
  finishSaving(whole);
  await vi.waitFor(() => expect(asks()).toBe(false), { timeout: 10_000 });

  view.edit();
  reader.close();
  expect(asks()).toBe(false);
});

test("Rule: Save and close asks again about what was changed meanwhile, and two requests to close are one question", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  const press = (choice: CloseAnswer) => [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(({ textContent }) => textContent === words.reader.close.choices[choice])!.click();
  let finishSaving!: (copy: SavedCopy) => void;
  pdf.saveCopy.mockImplementationOnce(() => new Promise((resolve) => { finishSaving = resolve; }));
  view.edit();
  const asked = [reader.mayClose(), reader.mayClose()];
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  press("save");
  await vi.waitFor(() => expect(pdf.saveCopy).toHaveBeenCalledTimes(1));
  view.edit();
  asked.push(reader.mayClose());
  expect(document.querySelector("dialog")).toBeNull();
  finishSaving(whole);
  await vi.waitFor(() => expect(document.querySelector("dialog")).not.toBeNull());
  press("keep-working");
  expect(await Promise.all(asked)).toEqual([false, false, false]);

  const later = reader.mayClose();
  press("save");
  expect(await later).toBe(true);
  expect(save).toHaveBeenCalledTimes(2);
});

test.each([
  ["that can't hold everything", partial, words.reader.missingFromCopy(partial.missing)],
  ["in which Adobe's programs show the old answers", old, words.reader.oldAnswersInCopy],
])("Rule: a copy %s keeps the PDF open to say so, once", async (_, copy, problem) => {
  const view = fakeView();
  const pdf = fakeDocument();
  pdf.saveCopy.mockResolvedValue(copy);
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  view.edit();
  const asked = reader.mayClose();
  [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(({ textContent }) => textContent === words.reader.close.choices.save)!.click();
  expect(await asked).toBe(false);
  expect(container.querySelector('[role="alert"]')!.textContent).toBe(problem);
  // Another copy would be the same.
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: closing waits for the copy that is being made, and stays when something is wrong with it", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  for (const copy of [partial, whole]) {
    let finishSaving!: (copy: SavedCopy) => void;
    pdf.saveCopy.mockImplementationOnce(() => new Promise((resolve) => { finishSaving = resolve; }));
    view.edit();
    saveButton().click();
    const asked = reader.mayClose();
    expect(document.querySelector("dialog")).toBeNull();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    finishSaving(copy);
    expect(await asked).toBe(copy === whole);
  }
  expect(document.querySelector("dialog")).toBeNull();
});

test("Rule: two copies are never made at once, and closing waits for all of them", async () => {
  const view = fakeView();
  const pdf = fakeDocument();
  const finish: ((copy: SavedCopy) => void)[] = [];
  pdf.saveCopy.mockImplementation(() => new Promise((resolve) => { finish.push(resolve); }));
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  view.edit();
  saveButton().click();
  const asked = reader.mayClose();
  // This change is only in the second copy.
  view.edit();
  for (const started of [1, 2]) {
    saveButton().click();
    expect(finish).toHaveLength(started);
    finish.at(-1)!(whole);
    await vi.waitFor(() => expect(finish).toHaveLength(started + 1));
    expect(document.querySelector("dialog")).toBeNull();
  }
  finish.at(-1)!(partial);
  expect(await asked).toBe(false);
  expect(save).toHaveBeenCalledTimes(3);
});

async function editedPdf(share: ShareFile | null) {
  const view = fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader(share);
  await reader.open(pdfFile("  Lease\\2027.PDF"));
  view.edit();
  return { reader, pdf };
}

async function expectCloseQuestion(reader: ReturnType<typeof makeReader>) {
  const asked = reader.mayClose();
  const dialog = document.querySelector("dialog")!;
  expect(dialog.textContent).toContain("Save your changes first?");
  expect(textButton("Close without saving", dialog)).toBeDefined();
  expect(textButton("Save and close", dialog)).toBeDefined();
  dialog.close();
  expect(await asked).toBe(false);
}

test("Rule: where the browser can't share a PDF the toolbar offers Save PDF alone", async () => {
  await editedPdf(null);
  expect(textButton("Share")).toBeUndefined();
  expect(saveButton()).toBeDefined();
});

test("Rule: Share gives the checked bytes as a PDF with the same safe name as Save PDF", async () => {
  const share = vi.fn<ShareFile>().mockResolvedValue("shared");
  const { reader } = await editedPdf(share);
  expect(shareButton().nextElementSibling).toBe(saveButton());
  expect(shareButton().classList.contains("button-secondary")).toBe(true);
  shareButton().click();
  expect(await reader.mayClose()).toBe(true);
  expect(save).not.toHaveBeenCalled();
  const file = share.mock.calls[0]![0];
  expect(file.type).toBe("application/pdf");
  expect(file.name).toBe("Lease_2027 (filled).pdf");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3));
  saveButton().click();
  await reader.mayClose();
  expect(save.mock.calls[0]![0].name).toBe(file.name);
});

test.each(["Share", "Save PDF"])("Rule: dismissing %s leaves the close question, finishing it clears the question", async (label) => {
  const share = vi.fn<ShareFile>().mockResolvedValue("shared");
  const { reader } = await editedPdf(share);
  if (label === "Share") share.mockResolvedValueOnce("dismissed");
  else save.mockResolvedValueOnce("dismissed");
  textButton(label)!.click();
  expect(await reader.mayClose()).toBe(false);
  expect(container.querySelector("[role=alert]")!.textContent).toBe("");
  await expectCloseQuestion(reader);
  textButton(label)!.click();
  expect(await reader.mayClose()).toBe(true);
});

const readyDialog = () => vi.waitFor(() => {
  const dialog = document.querySelector("dialog")!;
  expect(dialog?.textContent).toContain("Your PDF is ready");
  expect(dialog.textContent).toContain("Lease_2027 (filled).pdf");
  return dialog;
}, { timeout: 10_000 });

test("Rule: after the press expires the dialog shares the very same file without making a second copy", async () => {
  const share = vi.fn<ShareFile>().mockResolvedValueOnce("needs-press").mockResolvedValue("shared");
  const { reader, pdf } = await editedPdf(share);
  shareButton().click();
  textButton("Share", await readyDialog())!.click();
  expect(share).toHaveBeenCalledTimes(2);
  expect(await reader.mayClose()).toBe(true);
  expect(share.mock.calls[1]![0]).toBe(share.mock.calls[0]![0]);
  expect(pdf.saveCopy).toHaveBeenCalledOnce();
});

test("Rule: closing the ready dialog dismisses sharing", async () => {
  const share = vi.fn<ShareFile>().mockResolvedValue("needs-press");
  const { reader } = await editedPdf(share);
  shareButton().click();
  textButton("Cancel", await readyDialog())!.click();
  expect(await reader.mayClose()).toBe(false);
  expect(share).toHaveBeenCalledOnce();
  await expectCloseQuestion(reader);
});

test.each(["rejected", "needs-press"])("Rule: a %s retry from the ready dialog reports failure and leaves edits unsaved", async (result) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const share = vi.fn<ShareFile>().mockResolvedValueOnce("needs-press");
  if (result === "rejected") share.mockRejectedValueOnce(new Error());
  else share.mockResolvedValueOnce("needs-press");
  const { reader } = await editedPdf(share);
  shareButton().click();
  textButton("Share", await readyDialog())!.click();
  expect(await reader.mayClose()).toBe(false);
  expect(container.querySelector("[role=alert]:not([hidden])")?.textContent).toBe(words.reader.shareFailed);
  await expectCloseQuestion(reader);
});

test.each(["Share", "Save PDF"])("Rule: dismissing a queued %s leaves the previous copy's missing answers visible", async (queued) => {
  const share = vi.fn<ShareFile>().mockResolvedValue("shared");
  const { reader, pdf } = await editedPdf(share);
  pdf.saveCopy.mockResolvedValue(partial);
  if (queued === "Share") share.mockResolvedValueOnce("dismissed");
  else save.mockResolvedValueOnce("dismissed");
  textButton(queued === "Share" ? "Save PDF" : "Share")!.click();
  textButton(queued)!.click();
  expect(await reader.mayClose()).toBe(false);
  expect(pdf.saveCopy).toHaveBeenCalledTimes(2);
  expect(container.querySelector("[role=alert]:not([hidden])")?.textContent).toBe(words.reader.missingFromCopy(partial.missing));
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: a queued share failure appears alongside the missing answers in the saved copy", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { reader, pdf } = await editedPdf(async () => { throw new Error(); });
  pdf.saveCopy.mockResolvedValue(partial);
  saveButton().click();
  shareButton().click();
  expect(await reader.mayClose()).toBe(false);
  const message = container.querySelector("[role=alert]:not([hidden])")?.textContent;
  expect(message).toContain(words.reader.missingFromCopy(partial.missing));
  expect(message).toContain(words.reader.shareFailed);
});

test("Rule: closing during a queued Share waits for the warning even if only the first copy is incomplete", async () => {
  const { reader, pdf } = await editedPdf(async () => "shared");
  pdf.saveCopy.mockResolvedValueOnce(partial);
  saveButton().click();
  shareButton().click();
  expect(await reader.mayClose()).toBe(false);
  expect(container.querySelector("[role=alert]:not([hidden])")?.textContent).toBe(words.reader.missingFromCopy(partial.missing));
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: Share waits for Save and close, and closing waits for what Share has to say", async () => {
  const share = vi.fn<ShareFile>().mockResolvedValue("dismissed");
  const { reader, pdf } = await editedPdf(share);
  let finish!: () => void;
  save.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve("in-downloads"); }));
  const closing = reader.mayClose();
  textButton("Save and close", document.querySelector("dialog")!)!.click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 10_000 });
  shareButton().click();
  expect(pdf.saveCopy).toHaveBeenCalledOnce();
  finish();
  expect(await closing).toBe(false);
  expect(pdf.saveCopy).toHaveBeenCalledTimes(2);
  expect(share).toHaveBeenCalledOnce();
  expect(container.querySelector("[role=status]")?.textContent).toBe(words.reader.inDownloads);
});

test("Rule: a late request for another press never opens a dialog for a closed PDF", async () => {
  let finish!: () => void;
  const { reader } = await editedPdf(() => new Promise(resolve => { finish = () => resolve("needs-press"); }));
  shareButton().click();
  const closing = reader.mayClose();
  await vi.waitFor(() => expect(finish).toBeDefined(), { timeout: 10_000 });
  reader.close();
  finish();
  expect(await closing).toBe(false);
  expect(document.querySelector("dialog")).toBeNull();
});

test("Rule: Share tells what the copy misses and doesn't ask for the same changes again", async () => {
  const { reader, pdf } = await editedPdf(async () => "shared");
  pdf.saveCopy.mockResolvedValue(partial);
  shareButton().click();
  expect(await reader.mayClose()).toBe(false);
  expect(container.querySelector("[role=alert]")!.textContent).toContain("The copy you just made is missing: the answer in “City”");
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: a share failure says to save instead and the changes still count as unsaved", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { reader } = await editedPdf(async () => { throw new Error("private"); });
  shareButton().click();
  expect(await reader.mayClose()).toBe(false);
  expect(log.mock.calls).toEqual([["pdf.share_failed"]]);
  expect(container.querySelector("[role=alert]")!.textContent).toBe("The PDF couldn't be shared. Save it instead.");
  await expectCloseQuestion(reader);
});

test("Rule: only the phone's save status mentions downloads in the app", async () => {
  const { reader } = await editedPdf(null);
  save.mockResolvedValueOnce("in-downloads");
  saveButton().click();
  expect(await reader.mayClose()).toBe(true);
  const notice = "Saved with your phone's downloads.";
  expect(container.querySelector("[role=status]")?.textContent).toBe(notice);
  function checkWording(value: unknown) {
    if (typeof value === "object" && value) Object.values(value).forEach(checkWording);
    if (typeof value === "function") checkWording(value(value === words.reader.missingFromCopy ? partial.missing : "example"));
    if (typeof value === "string" && value !== notice) expect(value).not.toMatch(/download/i);
  }
  checkWording(words);
  saveButton().click();
  expect(await reader.mayClose()).toBe(true);
  expect(container.querySelector("[role=status]")?.textContent).toBe("");
});

async function saveAndCloseInApp(options: { save?: SaveFile }) {
  const view = fakeView();
  vi.mocked(openPdfDocument).mockResolvedValue(fakeDocument());
  const shell = bootApp({ container, share: null, ...options });
  onTestFinished(() => shell.destroy());
  const input = container.querySelector("input[type=file]")!;
  Object.defineProperty(input, "files", { value: [pdfFile()] });
  input.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(view.focus).toHaveBeenCalledOnce(), { timeout: 10_000 });
  view.edit();
  textButton("Back")!.click();
  textButton("Save and close", document.querySelector("dialog")!)!.click();
  await vi.waitFor(() => expect(view.destroy).toHaveBeenCalledOnce(), { timeout: 10_000 });
}

test("Rule: the browser's default Save and close starts the filled PDF download", async () => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local/pdf");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  onTestFinished(() => { vi.restoreAllMocks(); });
  await saveAndCloseInApp({});
  expect(click.mock.contexts).toEqual([expect.objectContaining({ download: "lease (filled).pdf", href: "blob:local/pdf" })]);
});

test("Rule: after Save and close the phone's save notice is still visible on the start screen", async () => {
  await saveAndCloseInApp({ save: async () => "in-downloads" });
  expect(container.querySelector('[role=status]:not([hidden])')?.textContent).toBe(words.reader.inDownloads);
});
