import { expect, test, vi } from "vitest";
import { saveCheckedCopy } from "./checked-copy.ts";
import { answer, button, form, open, size, typedText, widget } from "./form-fixture.ts";

test("Rule: round buttons that stand for the same choice are one answer, given, left alone or lost", async () => {
  const { document, pdf, give } = await open(form({ 11: button({ field: size, on: "small", state: "small" }) }));
  // pdf.js shows only one of them as chosen, before the person does anything.
  give(`${size + 2}R`, false);
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  expect((await document.saveCopy()).missing).toEqual([]);
  give(`${size + 1}R`, true);
  expect((await document.saveCopy()).missing).toEqual([]);
  give(`${size + 1}R`, false);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "size" }]);
});

test("The copy is opened once, and only when there is something to look for", async () => {
  const { pdf, give } = await open(form());
  const reopen = vi.fn(async (bytes: Uint8Array) => (await open(bytes)).pdf);
  await saveCheckedCopy({ pdf, reopen });
  expect(reopen).not.toHaveBeenCalled();
  give("5R", "Zoë");
  await saveCheckedCopy({ pdf, reopen });
  expect(reopen).toHaveBeenCalledTimes(1);
});

test("Rule: an answer nobody touched is looked for as well, by what the field showed before", async () => {
  const { document, pdf, give } = await open(form());
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  vi.spyOn(pdf, "saveDocument").mockResolvedValue(form({
    5: widget("/FT /Tx /T (person[0]) /TU (Full name)"),
    7: button({ field: answer, on: "yes" }),
    9: "<< /FT /Btn /Ff 32768 /T (order.size[0]) /V /large /Kids [10 0 R 11 0 R] >>",
    12: widget("/FT /Ch /Ff 2097152 /T (days) /V [(Mon)] /Opt [(Mon) (Tue) (Wed)]"),
  }));
  const missing = [...["Full name", "answer", "size", "days"].map((field) => ({ pageNumber: 1, field })), { pageNumber: 1, field: null }];
  expect((await document.saveCopy()).missing).toEqual(missing);
  // Once pdf.js has drawn the round button that is on, it keeps that the other one is off.
  give(`${size + 2}R`, false);
  expect((await document.saveCopy()).missing).toEqual(missing);
});

test("Rule: what only looks like a lost answer isn't named", async () => {
  // Another widget of the field, on a page pdf.js hasn't drawn: it shows the new answer in the copy.
  const twice = await open(form({
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [15 0 R 16 0 R] >>",
    5: "<< /FT /Tx /T (person[0]) /V (Ada) /Kids [15 0 R 16 0 R] >>",
    15: widget("/Parent 5 0 R"),
    16: widget("/Parent 5 0 R"),
  }));
  twice.give("15R", "Zoë");
  expect((await twice.document.saveCopy()).missing).toEqual([]);

  // A round button that doesn't say what it looks like, and one that says what was chosen before.
  const unanswered = "<< /FT /Btn /Ff 32768 /T (order.size[0]) /Kids [10 0 R 11 0 R] >>";
  const chosenBefore = unanswered.replace("/Kids", "/V /large /Kids");
  for (const other of [{ 9: unanswered, 11: widget(`/Parent ${size} 0 R`) }, { 9: chosenBefore, 10: button({ field: size, on: "small" }), 11: button({ field: size, on: "large", state: "large" }) }]) {
    const { document, give } = await open(form(other));
    give(`${size + 1}R`, true);
    expect((await document.saveCopy()).missing).toEqual([]);
  }

  // A third button is off, and the one chosen before is on a page that isn't drawn, so pdf.js didn't hear that it's off too.
  const three = await open(form({
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [10 0 R 11 0 R 15 0 R] >>",
    9: chosenBefore.replace("11 0 R]", "11 0 R 15 0 R]"),
    10: button({ field: size, on: "small" }),
    11: button({ field: size, on: "large", state: "large" }),
    15: button({ field: size, on: "medium" }),
  }));
  three.give(`${size + 1}R`, true);
  three.give("15R", false);
  expect((await three.document.saveCopy()).missing).toEqual([]);

  // The same with a list of what the buttons stand for, where pdf.js also hears that this button is off.
  const listed = await open(form({ 9: unanswered.replace("/Kids", "/Opt [(Small) (Large)] /Kids"), 10: button({ field: size, on: "0" }), 11: widget(`/Parent ${size} 0 R`) }));
  listed.give(`${size + 1}R`, true);
  listed.give(`${size + 2}R`, false);
  expect((await listed.document.saveCopy()).missing).toEqual([]);

  // Two questions without a name.
  const nameless = (answer: string) => open(form({
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [10 0 R 11 0 R 16 0 R] >>",
    9: "<< /FT /Btn /Ff 32768 /V /small /Kids [10 0 R 11 0 R] >>",
    15: `<< /FT /Btn /Ff 32768 ${answer} /Kids [16 0 R] >>`,
    16: button({ field: 15, on: "blue", state: answer ? "blue" : "Off" }),
  }));
  const bothAnswered = await nameless("/V /blue");
  bothAnswered.pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  expect((await bothAnswered.document.saveCopy()).missing).toEqual([]);
  // pdf.js takes them for one, and hears that all but the chosen button are off.
  const oneAnswered = await nameless("");
  for (const id of ["11R", "16R"]) oneAnswered.give(id, false);
  expect((await oneAnswered.document.saveCopy()).missing).toEqual([]);
  oneAnswered.give("16R", true);
  expect((await oneAnswered.document.saveCopy()).missing).toEqual([]);
});

test("Rule: when pdf.js was told that two round buttons of a question are chosen, the one that isn't in the copy is named", async () => {
  const { document, give } = await open(form());
  give(`${size + 1}R`, true);
  give(`${size + 2}R`, true);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "size" }]);
});

test("Rule: a page whose fields and marks can't be read doesn't keep the person from their copy", async () => {
  const { document, give } = await open(form({
    2: "<< /Type /Pages /Kids [3 0 R 15 0 R] /Count 2 >>",
    // What the page draws is under another number than the one it gives, and pdf.js looks there for the words that are highlighted.
    15: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 17 1 R /Annots [16 0 R] >>",
    16: "<< /Type /Annot /Subtype /Highlight /Rect [10 10 90 30] /QuadPoints [10 30 90 30 10 10 90 10] >>",
  }));
  give("5R", "Zoë");
  const { bytes, missing } = await document.saveCopy();
  expect(missing).toEqual([]);
  expect((await (await open(bytes)).read()).get("5R")).toBe("Zoë");
});

test("Rule: a missing city is named separately from any missing mark, even when nobody edited the city", async () => {
  const { document, pdf, give } = await open(form());
  vi.spyOn(pdf, "saveDocument").mockImplementation(async () => form({
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R 7 0 R 8 0 R 10 0 R 11 0 R 12 0 R] >>",
  }));
  give("5R", "Ada");
  const city = { pageNumber: 1, field: "city" };
  expect((await document.saveCopy()).missing).toEqual([city]);
  give("14R", "Bergen");
  expect((await document.saveCopy()).missing).toEqual([city]);
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  expect((await document.saveCopy()).missing).toEqual([city, { pageNumber: 1, field: null }]);
});

test("Rule: only an untouched field with the same answer can change number in the copy", async () => {
  const { document, pdf, give } = await open(form());
  const city = widget("/FT /Ch /T (city) /V (Oslo) /I [0] /Opt [(Oslo) (Bergen)]");
  const page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R 7 0 R 8 0 R 10 0 R 11 0 R 12 0 R 15 0 R] >>";
  vi.spyOn(pdf, "saveDocument")
    .mockResolvedValueOnce(form({ 3: page, 15: widget("/FT /Ch /T (city) /V (Bergen) /I [1] /Opt [(Oslo) (Bergen)]") }))
    .mockResolvedValue(form({ 3: page, 15: city }));
  give("5R", "Ada");
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "city" }]);
  expect((await document.saveCopy()).missing).toEqual([]);
  give("14R", "Oslo");
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "city" }]);
});

test("Rule: a renumbered radio or checkbox group must keep the same chosen option", async () => {
  const { document, pdf, give } = await open(form());
  const radioPage = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R 7 0 R 8 0 R 12 0 R 14 0 R 15 0 R 16 0 R] >>";
  const radioChanged = form({
    3: radioPage,
    9: "<< /FT /Btn /Ff 32768 /T (order.size[0]) /V /large /Kids [15 0 R 16 0 R] >>",
    15: button({ field: size, on: "small" }),
    16: button({ field: size, on: "large", state: "large" }),
  });
  const radioSame = form({
    3: radioPage,
    9: "<< /FT /Btn /Ff 32768 /T (order.size[0]) /V /small /Kids [15 0 R 16 0 R] >>",
    15: button({ field: size, on: "small", state: "small" }),
    16: button({ field: size, on: "large" }),
  });
  const checkboxPage = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R 10 0 R 11 0 R 12 0 R 14 0 R 15 0 R 16 0 R] >>";
  const checkboxChanged = form({
    3: checkboxPage,
    6: "<< /FT /Btn /T (answer) /V /no /Kids [15 0 R 16 0 R] >>",
    15: button({ field: answer, on: "yes" }),
    16: button({ field: answer, on: "no", state: "no" }),
  });
  const checkboxSame = form({
    3: checkboxPage,
    6: "<< /FT /Btn /T (answer) /V /yes /Kids [15 0 R 16 0 R] >>",
    15: button({ field: answer, on: "yes", state: "yes" }),
    16: button({ field: answer, on: "no" }),
  });
  vi.spyOn(pdf, "saveDocument")
    .mockResolvedValueOnce(radioChanged)
    .mockResolvedValueOnce(radioSame)
    .mockResolvedValueOnce(checkboxChanged)
    .mockResolvedValueOnce(checkboxSame);
  give("5R", "Ada");
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "size" }]);
  expect((await document.saveCopy()).missing).toEqual([]);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "answer" }]);
  expect((await document.saveCopy()).missing).toEqual([]);
});

test("Rule: an answer the person took away is gone from the copy and isn't reported as lost, however a list says nothing", async () => {
  const { document, give } = await open(form());
  give("5R", "");
  give("12R", null);
  give("14R", "");

  const { bytes, missing } = await document.saveCopy();
  expect(missing).toEqual([]);
  const copy = await (await open(bytes)).read();
  expect([copy.get("5R"), copy.get("12R"), copy.get("14R")]).toEqual(["", [], [""]]);
});

test("Rule: an answer that pdf.js leaves out of a copy without a word is named once, by the name for people where the form has one, with its page", async () => {
  const { document, pdf, give } = await open(form());
  const saving = vi.spyOn(pdf, "saveDocument").mockImplementation(async () => form());
  give("5R", "Zoë");
  give(`${answer + 1}R`, false);
  give(`${answer + 2}R`, true);
  give(`${size + 1}R`, false);
  give(`${size + 2}R`, true);
  give("12R", ["Mon", "Wed"]);
  give("14R", "Bergen");
  const { bytes, missing } = await document.saveCopy();
  expect(bytes).toEqual(form());
  expect(missing).toEqual(["Full name", "answer", "size", "days", "city"].map((field) => ({ pageNumber: 1, field })));
  // What the page shows is what the copy holds.
  give("5R", "Ada");
  give(`${answer + 1}R`, true);
  give(`${answer + 2}R`, false);
  give("12R", ["Mon", "Tue"]);
  give("14R", ["Oslo"]);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "size" }]);
  saving.mockRestore();
  expect((await document.saveCopy()).missing).toEqual([]);

  // pdf.js can't write that no round button is chosen any more.
  give(`${size + 2}R`, false);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "size" }]);

  const phones = form({ 5: widget("/FT /Tx /T (home.phone[0])"), 14: widget("/FT /Tx /T (work.phone[0])") });
  const alike = await open(phones.slice());
  vi.spyOn(alike.pdf, "saveDocument").mockResolvedValue(phones.slice());
  alike.give("5R", "12");
  alike.give("14R", "34");
  expect((await alike.document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: "phone" }, { pageNumber: 1, field: "phone" }]);
});

test("Rule: what the person adds to a page is counted in the copy, and a page that lost some of it is named", async () => {
  const { document, pdf } = await open(form());
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  pdf.annotationStorage.setValue("pdfjs_internal_editor_1", typedText("in Oslo"));
  expect((await document.saveCopy()).missing).toEqual([]);

  vi.spyOn(pdf, "saveDocument").mockResolvedValueOnce(form());
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: null }]);
});

test("Rule: marks and answers are looked for on every page that has one, and each page is named", async () => {
  const twoPages = form({
    2: "<< /Type /Pages /Kids [3 0 R 15 0 R] /Count 2 >>",
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R] >>",
    15: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [9 0 R 10 0 R 11 0 R] >>",
  });
  const { document, pdf, give } = await open(twoPages);
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  give(`${size + 1}R`, false);
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 2, field: "size" }]);

  pdf.annotationStorage.setValue("pdfjs_internal_editor_1", { ...typedText("Signed"), pageIndex: 1 });
  vi.spyOn(pdf, "saveDocument").mockResolvedValue(twoPages.slice());
  expect((await document.saveCopy()).missing).toEqual([{ pageNumber: 1, field: null }, { pageNumber: 2, field: "size" }, { pageNumber: 2, field: null }]);
});

test("Rule: what the person changes while a copy is being made isn't mistaken for a lost answer, and is in the next copy", async () => {
  const { document, give } = await open(form());
  give("5R", "Zoë");
  const saving = document.saveCopy();
  give("5R", "Zoë Berg");
  give("14R", "Bergen");

  const { bytes, missing } = await saving;
  expect(missing).toEqual([]);
  expect((await (await open(bytes)).read()).get("5R")).toBe("Zoë");
  expect((await (await open((await document.saveCopy()).bytes)).read()).get("5R")).toBe("Zoë Berg");
});

test("The copy is closed again after it was read, also when that fails", async () => {
  const { pdf, give } = await open(form());
  give("5R", "Zoë");
  const { pdf: copy } = await open(form());
  const closing = vi.spyOn(copy.loadingTask, "destroy");
  vi.spyOn(copy, "getPage").mockRejectedValue(new Error("Damaged copy"));
  await expect(saveCheckedCopy({ pdf, reopen: async () => copy })).rejects.toThrow("Damaged copy");
  expect(closing).toHaveBeenCalledTimes(1);
});

test("A PDF without changes is handed over as it is", async () => {
  const { document, pdf } = await open(form());
  const saving = vi.spyOn(pdf, "saveDocument");
  expect(await document.saveCopy()).toEqual({ bytes: form(), missing: [], hasOldAnswers: false, leavesOutAnswers: false });
  expect(saving).not.toHaveBeenCalled();
});
