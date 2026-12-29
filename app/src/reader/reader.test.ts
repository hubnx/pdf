// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { SavedCopy } from "../document/checked-copy.ts";
import { InvalidPdfError, PdfPasswordRequiredError } from "../document/pdf-errors.ts";
import { DEFAULT_MAX_PDF_BYTES, openPdfDocument, type LoadedPdfDocument } from "../document/pdf-loader.ts";
import { startDownload } from "../local-download/download.ts";
import { showPages, type PageViewState } from "../viewer/page-view.ts";
import { words } from "../words.ts";
import type { CloseAnswer } from "./close-dialog.ts";
import { createReader } from "./reader.ts";

// pdf.js's viewer needs a real layout, so the browser check covers it; these tests cover what the reader does around it.
vi.mock("../viewer/page-view.ts", () => ({ showPages: vi.fn() }));
vi.mock("../local-download/download.ts", () => ({ startDownload: vi.fn() }));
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
function makeReader() {
  const reader = createReader({ container, fillAndSign, signatures, now: () => new Date(2026, 11, 21) });
  // It asks before the window closes for as long as its PDF is open.
  onTestFinished(() => reader.close());
  return reader;
}
afterEach(() => {
  document.body.replaceChildren();
  vi.resetAllMocks();
});

const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const downloadButton = () => [...container.querySelectorAll("button")].find((item) => item.textContent === words.reader.download)!;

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

test("Rule: Download hands over the filled copy under its own name, and a failure keeps the PDF open", async () => {
  fakeView();
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reader = makeReader();
  await reader.open(pdfFile("Lease 2027.PDF"));

  downloadButton().click();
  await vi.waitFor(() => {
    expect(startDownload).toHaveBeenCalledWith(expect.objectContaining({
      kind: "pdf", bytes: new Uint8Array([1, 2, 3]), baseName: "Lease 2027 (filled)",
    }));
  }, { timeout: 10_000 });

  pdf.saveCopy.mockRejectedValueOnce(new Error("private file text"));
  downloadButton().click();
  const problem = container.querySelector<HTMLElement>('[role="alert"]')!;
  await vi.waitFor(() => expect(problem.hidden).toBe(false), { timeout: 10_000 });
  expect(problem.textContent).toBe(words.reader.downloadFailed);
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

  downloadButton().click();
  await vi.waitFor(() => expect(problem.textContent).toContain("“Name” on page 2"));
  expect(problem.textContent).toContain("“Phone” on page 2, 3 more on pages 2, 4.");
  expect(problem.textContent).toContain(words.reader.oldAnswersInCopy);
  const note = container.querySelector<HTMLElement>(".reader-note")!;
  expect(note.hidden).toBe(true);
  expect(words.reader.missingFromCopy(missing.slice(0, 6))).toContain("1 more on page 2.");
  expect(startDownload).toHaveBeenCalledWith(expect.objectContaining({ bytes: new Uint8Array([4]) }));
  downloadButton().click();
  await vi.waitFor(() => expect(problem.textContent).toContain("something you added to page 3."));
  expect(problem.nextElementSibling).toBe(note);
  expect([note.getAttribute("role"), note.hidden, note.textContent]).toEqual(["status", false, words.reader.secondSetLeftOut]);
  downloadButton().click();
  expect([note.hidden, note.textContent]).toEqual([true, ""]);
  await vi.waitFor(() => expect(startDownload).toHaveBeenCalledTimes(3));
  expect(problem.hidden).toBe(true);
});

test("Rule: Download first ends the typing on a page, so its last words are in the copy and not a change since", async () => {
  const view = fakeView();
  const { marks } = view;
  const pdf = fakeDocument();
  vi.mocked(openPdfDocument).mockResolvedValue(pdf);
  const reader = makeReader();
  await reader.open(pdfFile());
  marks.finishEditing.mockImplementationOnce(() => { expect(pdf.saveCopy).not.toHaveBeenCalled(); view.edit(); });
  downloadButton().click();
  expect(marks.finishEditing).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(startDownload).toHaveBeenCalledTimes(1));
  expect(await reader.mayClose()).toBe(true);
  // A move by keys that pdf.js hasn't told of yet.
  marks.finishEditing.mockImplementationOnce(() => view.edit());
  void reader.mayClose();
  expect(document.querySelector("dialog")).not.toBeNull();
});

test("Rule: a PDF with a damaged page says at once that no copy can be made of it, and says so again when Download fails", async () => {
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
  downloadButton().click();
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
  expect(await answer("download")).toBe(false);
  expect(container.querySelector<HTMLElement>('[role="alert"]')!.hidden).toBe(false);
  pdf.saveCopy.mockResolvedValueOnce({ ...whole, leavesOutAnswers: true });
  expect(await answer("download")).toBe(true);
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("");
  expect(container.querySelector(".reader-note")!.textContent).toBe(words.reader.secondSetLeftOut);
  expect(startDownload).toHaveBeenCalledTimes(1);
  // They are in a file now.
  expect(await reader.mayClose()).toBe(true);

  view.edit();
  reader.close();
  // The next PDF isn't asked about the last one's changes.
  expect(await reader.mayClose()).toBe(true);
});

test("Rule: the browser asks before a tab with such changes closes or reloads, even when they came during a download", async () => {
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
  downloadButton().click();
  view.edit();
  finishSaving(whole);
  await vi.waitFor(() => expect(startDownload).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  expect(asks()).toBe(true);
  downloadButton().click();
  await vi.waitFor(() => expect(asks()).toBe(false), { timeout: 10_000 });
  // Another copy of the same, not handed over yet.
  pdf.saveCopy.mockImplementationOnce(() => new Promise((resolve) => { finishSaving = resolve; }));
  downloadButton().click();
  expect(asks()).toBe(true);
  finishSaving(whole);
  await vi.waitFor(() => expect(asks()).toBe(false), { timeout: 10_000 });

  view.edit();
  reader.close();
  expect(asks()).toBe(false);
});

test("Rule: Download and close asks again about what was changed meanwhile, and two requests to close are one question", async () => {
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
  press("download");
  await vi.waitFor(() => expect(pdf.saveCopy).toHaveBeenCalledTimes(1));
  view.edit();
  asked.push(reader.mayClose());
  expect(document.querySelector("dialog")).toBeNull();
  finishSaving(whole);
  await vi.waitFor(() => expect(document.querySelector("dialog")).not.toBeNull());
  press("keep-working");
  expect(await Promise.all(asked)).toEqual([false, false, false]);

  const later = reader.mayClose();
  press("download");
  expect(await later).toBe(true);
  expect(startDownload).toHaveBeenCalledTimes(2);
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
  [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(({ textContent }) => textContent === words.reader.close.choices.download)!.click();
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
    downloadButton().click();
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
  downloadButton().click();
  const asked = reader.mayClose();
  // This change is only in the second copy.
  view.edit();
  for (const started of [1, 2]) {
    downloadButton().click();
    expect(finish).toHaveLength(started);
    finish.at(-1)!(whole);
    await vi.waitFor(() => expect(finish).toHaveLength(started + 1));
    expect(document.querySelector("dialog")).toBeNull();
  }
  finish.at(-1)!(partial);
  expect(await asked).toBe(false);
  expect(startDownload).toHaveBeenCalledTimes(3);
});
