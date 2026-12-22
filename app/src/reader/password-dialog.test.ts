// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { PdfIncorrectPasswordError, PdfLoadFailedError } from "../document/pdf-errors.ts";
import type { LoadedPdfDocument } from "../document/pdf-loader.ts";
import { words } from "../words.ts";
import { askPassword } from "./password-dialog.ts";

const secret = "right-secret";
const unlocked = () => ({ destroy: vi.fn(async () => {}) }) as unknown as LoadedPdfDocument & { destroy: ReturnType<typeof vi.fn> };

function ask(open: (password: string) => Promise<LoadedPdfDocument>) {
  const controller = new AbortController();
  const answer = askPassword({ ownerDocument: document, fileName: "payslip.pdf", open, signal: controller.signal });
  const dialog = document.querySelector("dialog")!;
  const field = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
  const problem = dialog.querySelector<HTMLElement>('[role="alert"]')!;
  return { answer, dialog, field, problem, controller, send(password: string) { field.value = password; dialog.querySelector("form")!.requestSubmit(); } };
}

afterEach(() => document.body.replaceChildren());

test("Rule: a wrong password says so and keeps asking; the right one opens the PDF and leaves no trace of itself", async () => {
  const pdf = unlocked();
  const asked = ask(async (password) => {
    if (password !== secret) throw new PdfIncorrectPasswordError();
    return pdf;
  });
  expect(asked.dialog.textContent).toContain("payslip.pdf");
  asked.send("wrong");
  await vi.waitFor(() => expect(asked.problem.textContent).toBe(new PdfIncorrectPasswordError().userMessage), { timeout: 10_000 });
  expect(asked.dialog.open).toBe(true);

  asked.send(secret);
  expect(await asked.answer).toBe(pdf);
  expect(document.querySelector("dialog")).toBeNull();
  expect(asked.field.value).toBe("");
});

test("Rule: a wrong password says nothing against another one typed meanwhile", async () => {
  let refuse!: (error: Error) => void;
  const asked = ask(() => new Promise((_, reject) => { refuse = reject; }));
  const openButton = asked.dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  asked.send("wrong");
  asked.field.value = secret;
  refuse(new PdfIncorrectPasswordError());
  await vi.waitFor(() => expect(openButton.disabled).toBe(false));
  expect(asked.problem.textContent).toBe("");
  expect(asked.dialog.open).toBe(true);
  asked.controller.abort();
});

test("Rule: cancelling while a password is tried answers null, and a PDF that opens later is closed", async () => {
  const pdf = unlocked();
  let finish!: (document: LoadedPdfDocument) => void;
  const asked = ask(() => new Promise((resolve) => { finish = resolve; }));
  asked.send(secret);
  [...asked.dialog.querySelectorAll("button")].find((button) => button.textContent === words.cancel)!.click();
  expect(await asked.answer).toBeNull();
  finish(pdf);
  await vi.waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1), { timeout: 10_000 });
});

test("Rule: a PDF that opens just after Escape, before the dialog says it has closed, is closed too", async () => {
  const pdf = unlocked();
  let finish!: (document: LoadedPdfDocument) => void;
  const asked = ask(() => new Promise((resolve) => { finish = resolve; }));
  asked.send(secret);
  asked.dialog.removeAttribute("open");
  finish(pdf);
  await vi.waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1));
  asked.dialog.dispatchEvent(new Event("close"));
  expect(await asked.answer).toBeNull();
});

test("Rule: any other failure ends the question with that failure", async () => {
  const asked = ask(async () => { throw new PdfLoadFailedError(); });
  asked.send(secret);
  await expect(asked.answer).rejects.toThrow(PdfLoadFailedError);
  expect(document.querySelector("dialog")).toBeNull();
});

test("Rule: the password can be shown, and stays hidden until asked", () => {
  const asked = ask(async () => unlocked());
  const show = asked.dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  show.checked = true;
  show.dispatchEvent(new Event("change"));
  expect(asked.field.type).toBe("text");
  asked.controller.abort();
});
