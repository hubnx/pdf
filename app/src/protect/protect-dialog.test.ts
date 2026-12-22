// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { PasswordProtectionError, protectWords, type ValidatedProtectOptions } from "./password-options.ts";
import { mountProtectDialog } from "./protect-dialog.ts";

let activeDestroy: (() => void) | undefined;
const flushMicrotasks = async () => { await Promise.resolve(); await Promise.resolve(); };
const cleanup = () => { activeDestroy?.(); activeDestroy = undefined; document.body.innerHTML = ""; };
afterEach(cleanup);

function setup(overrides: {
  onSubmit?: (validated: ValidatedProtectOptions) => Promise<void> | void;
  onCancel?: () => void;
} = {}) {
  cleanup();
  const outsideButton = document.createElement("button");
  const container = document.createElement("div");
  document.body.append(outsideButton, container);
  outsideButton.focus();

  const onSubmit = vi.fn<(validated: ValidatedProtectOptions) => Promise<void> | void>(overrides.onSubmit);
  const onCancel = vi.fn<() => void>(overrides.onCancel);
  const mounted = mountProtectDialog({ container, inputPath: "/dir/taxes.pdf", onSubmit, onCancel });
  activeDestroy = mounted.destroy;

  const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const by = <T extends Element>(selector: string) => form.querySelector<T>(selector)!;
  const openInput = by<HTMLInputElement>('input[name="openPassword"]');
  const confirmInput = by<HTMLInputElement>('input[name="confirmOpenPassword"]');
  const ownerInput = by<HTMLInputElement>('input[name="ownerPassword"]');
  const toggleButton = by<HTMLButtonElement>("button[aria-pressed]");
  const alertRegion = by<HTMLElement>('[role="alert"]');
  const submitButton = by<HTMLButtonElement>('button[type="submit"]');
  const cancelButton = Array.from(form.querySelectorAll<HTMLButtonElement>('button[type="button"]'))
    .find((button) => button !== toggleButton)!;
  const inputs = [openInput, confirmInput, ownerInput];

  return {
    mounted, outsideButton, dialog, openInput, confirmInput, ownerInput, toggleButton, alertRegion,
    cancelButton, inputs, controls: [...inputs, toggleButton, submitButton, cancelButton], onSubmit, onCancel,
    fill: (open: string, confirm = open, owner = "") => {
      openInput.value = open; confirmInput.value = confirm; ownerInput.value = owner;
    },
    submit: () => form.dispatchEvent(new Event("submit", { cancelable: true })),
    expectCleared: () => {
      expect(inputs.map((input) => input.value)).toEqual(["", "", ""]);
      expect(inputs.every((input) => input.type === "password")).toBe(true);
    },
  };
}

test("Rule: dialog exposes accessible alerts, focuses invalid inputs, and toggles visibility", () => {
  const ctx = setup();
  expect(ctx.dialog.getAttribute("aria-modal")).toBe("true");
  expect(document.getElementById(ctx.dialog.getAttribute("aria-labelledby")!)?.textContent)
    .toBe(protectWords.protectDialogTitle);
  expect(ctx.inputs.every((input) => input.autocomplete === "new-password")).toBe(true);

  ctx.fill("valid-password-1", "valid-password-2");
  ctx.submit();
  expect(ctx.onSubmit).not.toHaveBeenCalled();
  expect(ctx.alertRegion.textContent).toBe(protectWords.protectErrorPasswordMismatch);
  expect(document.activeElement).toBe(ctx.confirmInput);

  ctx.fill("valid-password-1", "valid-password-1", "valid-password-1");
  ctx.submit();
  expect(ctx.alertRegion.textContent).toBe(protectWords.protectErrorDuplicateOwnerPassword);
  expect(document.activeElement).toBe(ctx.ownerInput);

  for (const [pressed, type] of [["true", "text"], ["false", "password"]] as const) {
    ctx.toggleButton.click();
    expect(ctx.toggleButton.getAttribute("aria-pressed")).toBe(pressed);
    expect(ctx.inputs.every((input) => input.type === type)).toBe(true);
  }
});

test("Rule: submit, cancel, Escape inside dialog, and destroy all clear password inputs", () => {
  const actions: Array<{ run: (ctx: ReturnType<typeof setup>) => void; cancelled: boolean; submitted?: boolean }> = [
    { run: (ctx) => ctx.submit(), cancelled: false, submitted: true },
    { run: (ctx) => ctx.cancelButton.click(), cancelled: true },
    { run: (ctx) => ctx.openInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), cancelled: true },
    { run: (ctx) => ctx.mounted.destroy(), cancelled: false },
  ];

  for (const action of actions) {
    const ctx = setup();
    ctx.fill("  open-secret-99  ", "  open-secret-99  ", "owner-secret-88");
    action.run(ctx);
    ctx.expectCleared();
    expect(ctx.onCancel).toHaveBeenCalledTimes(action.cancelled ? 1 : 0);
    if (action.submitted) {
      expect(ctx.onSubmit).toHaveBeenCalledWith({
        inputPath: "/dir/taxes.pdf", outputPath: "/dir/taxes (protected).pdf", algorithm: "AES-256",
        openPassword: "  open-secret-99  ", ownerPassword: "owner-secret-88",
      });
    }
  }
});

test("Rule: submission failures show only fixed wording, never a callback-supplied message", async () => {
  const overridden = Object.assign(new PasswordProtectionError("OPEN_PASSWORD_TOO_SHORT"), {
    userMessage: "leaked-secret-password",
  });
  for (const onSubmit of [
    () => { throw overridden; },
    async () => { throw overridden; },
    async () => { throw new Error("engine failed: leaked-secret-password"); },
  ]) {
    const ctx = setup({ onSubmit });
    ctx.fill("async-secret-99");
    ctx.submit();
    await flushMicrotasks();
    expect(ctx.alertRegion.textContent).toBe(protectWords.protectErrorSubmitFailed);
    expect(ctx.alertRegion.textContent).not.toContain("leaked-secret-password");
    ctx.expectCleared();
  }
});

test("Rule: async submission disables all controls, blocks cancel, and clears fields when settled", async () => {
  for (const outcome of ["resolve", "reject"] as const) {
    let settle!: () => void;
    const ctx = setup({
      onSubmit: () => new Promise<void>((resolve, reject) => {
        settle = () => (outcome === "resolve" ? resolve() : reject(new Error("boom")));
      }),
    });

    let controlsDisabledWhenDialogFocused: boolean | undefined;
    ctx.dialog.addEventListener("focus", () => {
      controlsDisabledWhenDialogFocused = ctx.controls.some((control) => control.disabled);
    });

    ctx.fill("async-secret-99", "async-secret-99", "owner-secret-88");
    ctx.submit();
    expect(controlsDisabledWhenDialogFocused).toBe(false);
    expect(document.activeElement).toBe(ctx.dialog);
    expect(ctx.controls.every((control) => control.disabled)).toBe(true);
    ctx.cancelButton.click();
    ctx.dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(ctx.onCancel).not.toHaveBeenCalled();

    ctx.fill("raced-secret-11", "raced-secret-11", "raced-owner-22");
    settle();
    await flushMicrotasks();
    expect(ctx.controls.every((control) => !control.disabled)).toBe(true);
    expect(document.activeElement).toBe(ctx.openInput);
    ctx.expectCleared();
    if (outcome === "reject") expect(ctx.alertRegion.textContent).toBe(protectWords.protectErrorSubmitFailed);
  }
});

test("Rule: modal dialog moves focus inside, traps focus, and handles Escape only inside itself", () => {
  const ctx = setup();
  expect(document.activeElement).toBe(ctx.openInput);

  ctx.cancelButton.focus();
  ctx.cancelButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(ctx.openInput);
  ctx.openInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(ctx.cancelButton);

  ctx.outsideButton.focus();
  expect(ctx.dialog.contains(document.activeElement)).toBe(true);

  ctx.outsideButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(ctx.onCancel).not.toHaveBeenCalled();

  ctx.mounted.destroy();
  expect(document.activeElement).toBe(ctx.outsideButton);
});

test("Rule: mounting a second dialog hands focus trapping to the topmost dialog without recursion", () => {
  const first = setup();
  const secondContainer = document.createElement("div");
  document.body.append(secondContainer);
  const second = mountProtectDialog({
    container: secondContainer,
    inputPath: "/dir/second.pdf",
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
  });
  try {
    const secondDialog = secondContainer.querySelector<HTMLElement>('[role="dialog"]')!;
    const secondOpenInput = secondDialog.querySelector<HTMLInputElement>('input[name="openPassword"]')!;
    expect(document.activeElement).toBe(secondOpenInput);

    first.outsideButton.focus();
    expect(secondDialog.contains(document.activeElement)).toBe(true);

    first.openInput.focus();
    expect(secondDialog.contains(document.activeElement)).toBe(true);

    second.destroy();
    expect(first.dialog.contains(document.activeElement)).toBe(true);

    first.outsideButton.focus();
    expect(first.dialog.contains(document.activeElement)).toBe(true);
  } finally {
    second.destroy();
  }
});
