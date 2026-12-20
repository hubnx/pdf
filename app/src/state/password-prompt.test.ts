import { expect, test, vi } from "vitest";
import { InvalidPdfError, PdfIncorrectPasswordError, PdfPasswordRequiredError } from "../document/pdf-errors.ts";
import type { LoadedPdfDocument } from "../document/pdf-loader.ts";
import { createPasswordPromptController } from "./password-prompt.ts";

const bytes = new Uint8Array([1]);
const document: LoadedPdfDocument = {
  pageCount: 1, getPage: vi.fn(), getOutline: vi.fn(), resolveDestinationPageNumber: vi.fn(),
  saveBytes: vi.fn(), destroy: vi.fn(),
};

function protectedPdf(options: { maxAttempts?: number } = {}) {
  const openDocument = vi.fn(async ({ password }: { password?: string }) => {
    if (password === undefined) throw new PdfPasswordRequiredError();
    if (password !== "right-secret") throw new PdfIncorrectPasswordError();
    return document;
  });
  return { openDocument, prompt: createPasswordPromptController({ openDocument, ...options }) };
}

test("unencrypted PDFs unlock immediately and non-password errors propagate", async () => {
  const openDocument = vi.fn().mockResolvedValueOnce(document).mockRejectedValueOnce(new InvalidPdfError());
  const prompt = createPasswordPromptController({ openDocument });
  expect(prompt.getState()).toEqual({ status: "idle" });
  expect(await prompt.open(bytes)).toEqual({ status: "unlocked", document });
  expect(openDocument).toHaveBeenCalledWith({ bytes });
  await expect(prompt.open(bytes)).rejects.toThrow(InvalidPdfError);
});

test("an empty password costs no attempt and password retries leave no secret in any state", async () => {
  const { prompt, openDocument } = protectedPdf();
  expect(await prompt.open(bytes)).toEqual({ status: "prompting", attemptCount: 0, lastErrorMessage: null });
  expect(await prompt.submitPassword("")).toEqual({
    status: "prompting", attemptCount: 0, lastErrorMessage: "Enter a password.",
  });
  expect(openDocument).toHaveBeenCalledTimes(1);
  const retry = prompt.submitPassword("wrong-secret");
  expect(prompt.getState()).toEqual({ status: "submitting" });
  expect(await retry).toEqual({
    status: "prompting", attemptCount: 1, lastErrorMessage: new PdfIncorrectPasswordError().userMessage,
  });
  expect(await prompt.submitPassword("right-secret")).toEqual({ status: "unlocked", document });
});

test("another password request keeps the PDF and the previous attempt count", async () => {
  const { prompt, openDocument } = protectedPdf({ maxAttempts: 2 });
  await prompt.open(bytes);
  await prompt.submitPassword("wrong");
  openDocument.mockRejectedValueOnce(new PdfPasswordRequiredError());
  expect(await prompt.submitPassword("retry")).toEqual({
    status: "prompting", attemptCount: 1, lastErrorMessage: null,
  });
  expect(await prompt.submitPassword("right-secret")).toEqual({ status: "unlocked", document });
  expect(openDocument).toHaveBeenLastCalledWith({ bytes, password: "right-secret" });
});

test.each([{}, { maxAttempts: 1 }])("lockout and cancellation require reopening (%j)", async options => {
  const { prompt, openDocument } = protectedPdf(options);
  const limit = options.maxAttempts ?? 5;
  await prompt.open(bytes);
  for (let count = 1; count < limit; count++) {
    expect(await prompt.submitPassword("wrong")).toMatchObject({ attemptCount: count });
  }
  const locked = await prompt.submitPassword("wrong");
  expect(locked).toMatchObject({ attemptCount: limit, lastErrorMessage: expect.stringContaining("Reopen") });
  expect(await prompt.submitPassword("right-secret")).toEqual(locked);
  expect(openDocument).toHaveBeenCalledTimes(limit + 1);
  expect(await prompt.open(bytes)).toMatchObject({ attemptCount: 0 });
  expect(prompt.cancel()).toEqual({ status: "cancelled" });
  expect(await prompt.submitPassword("right-secret")).toEqual({ status: "cancelled" });
  expect(openDocument).toHaveBeenCalledTimes(limit + 2);
});

test("cancelling during submission disposes of the late document", async () => {
  const { prompt } = protectedPdf();
  await prompt.open(bytes);
  const opening = prompt.submitPassword("right-secret");
  prompt.cancel();
  expect(await opening).toEqual({ status: "cancelled" });
  expect(document.destroy).toHaveBeenCalledOnce();
});
