import {
  PasswordProtectionError,
  protectWords as words,
  validateProtectOptions,
  type ValidatedProtectOptions,
} from "./password-options.ts";

let nextDialogId = 0;

// Track active protect dialogs per document so only the topmost dialog traps focus.
const activeDialogs = new WeakMap<Document, HTMLElement[]>();

function removeActiveDialog(doc: Document, dialog: HTMLElement): void {
  const stack = activeDialogs.get(doc);
  if (!stack) return;
  const index = stack.lastIndexOf(dialog);
  if (index >= 0) stack.splice(index, 1);
  if (stack.length === 0) activeDialogs.delete(doc);
}

const FIELD_SPECS = [
  { key: "open", name: "openPassword", label: words.protectOpenPasswordLabel, required: true },
  { key: "confirm", name: "confirmOpenPassword", label: words.protectConfirmPasswordLabel, required: true },
  { key: "owner", name: "ownerPassword", label: words.protectOwnerPasswordLabel, required: false },
] as const;

export function mountProtectDialog(options: {
  container: HTMLElement;
  inputPath: string;
  onSubmit: (validated: ValidatedProtectOptions) => Promise<void> | void;
  onCancel: () => void;
}): { destroy(): void } {
  const doc = options.container.ownerDocument;
  const previouslyFocused = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const prefix = `hubnx-protect-dialog-${++nextDialogId}`;
  const listeners = new AbortController();
  const signal = { signal: listeners.signal };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const dialog = el("div", { role: "dialog", "aria-modal": "true", "aria-labelledby": `${prefix}-title`, tabindex: "-1" });
  const heading = el("h2", { id: `${prefix}-title` }, words.protectDialogTitle);
  const form = el("form");
  form.noValidate = true;

  const fieldEntries = FIELD_SPECS.map((spec) => {
    const id = `${prefix}-${spec.key}`;
    const input = el("input", {
      id, name: spec.name, type: "password", autocomplete: "new-password",
      ...(spec.required ? { "aria-required": "true" } : {}),
    });
    const wrapper = el("div");
    wrapper.append(el("label", { for: id }, spec.label), input);
    return { wrapper, input };
  });
  const [openInput, confirmInput, ownerInput] = fieldEntries.map((entry) => entry.input) as [
    HTMLInputElement, HTMLInputElement, HTMLInputElement,
  ];
  const passwordInputs = [openInput, confirmInput, ownerInput];
  const toggleButton = el("button", { type: "button", "aria-pressed": "false" }, words.protectShowPasswords);
  const alertRegion = el("p", { role: "alert" });
  const submitButton = el("button", { type: "submit" }, words.protectSubmitButton);
  const cancelButton = el("button", { type: "button" }, words.protectCancelButton);
  const controls: Array<HTMLInputElement | HTMLButtonElement> = [...passwordInputs, toggleButton, submitButton, cancelButton];

  let passwordsVisible = false;
  let destroyed = false;
  let submitting = false;

  const setPasswordsVisible = ({ visible }: { visible: boolean }) => {
    passwordsVisible = visible;
    for (const input of passwordInputs) input.type = visible ? "text" : "password";
    toggleButton.setAttribute("aria-pressed", String(visible));
    toggleButton.textContent = visible ? words.protectHidePasswords : words.protectShowPasswords;
  };

  const setSubmitting = ({ busy }: { busy: boolean }) => {
    submitting = busy;
    if (busy) {
      // Move focus to the dialog before disabling controls so Chromium does not drop focus to document.body.
      if (dialog.contains(doc.activeElement)) dialog.focus();
      for (const control of controls) control.disabled = true;
    } else {
      for (const control of controls) control.disabled = false;
      if (doc.activeElement === dialog) openInput.focus();
    }
  };

  const clearPasswordInputs = () => {
    for (const input of passwordInputs) { input.value = ""; input.removeAttribute("aria-invalid"); }
    setPasswordsVisible({ visible: false });
  };

  const showError = (message: string, targetInput?: HTMLInputElement) => {
    alertRegion.textContent = message;
    for (const input of passwordInputs) input.removeAttribute("aria-invalid");
    if (targetInput) { targetInput.setAttribute("aria-invalid", "true"); targetInput.focus(); }
  };

  // Never show callback-supplied text: an overridden error could echo a password onto the page.
  const reportSubmitFailure = () => { if (!destroyed) showError(words.protectErrorSubmitFailed); };

  const handleCancel = () => {
    if (destroyed || submitting) return;
    alertRegion.textContent = "";
    clearPasswordInputs();
    options.onCancel();
  };

  toggleButton.addEventListener("click", () => setPasswordsVisible({ visible: !passwordsVisible }), signal);
  cancelButton.addEventListener("click", handleCancel, signal);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (destroyed || submitting) return;
    let validated: ValidatedProtectOptions;
    try {
      validated = validateProtectOptions({
        inputPath: options.inputPath,
        openPassword: openInput.value,
        confirmOpenPassword: confirmInput.value,
        ...(ownerInput.value.length > 0 ? { ownerPassword: ownerInput.value } : {}),
      });
    } catch (error) {
      if (!(error instanceof PasswordProtectionError)) throw error;
      const target = error.code === "OPEN_PASSWORD_MISMATCH"
        ? confirmInput
        : error.code.includes("OWNER_PASSWORD") ? ownerInput : openInput;
      showError(error.userMessage, target);
      return;
    }

    alertRegion.textContent = "";
    // Clear secrets from DOM inputs immediately upon hand-off.
    clearPasswordInputs();
    try {
      const result = options.onSubmit(validated);
      if (result && typeof result.then === "function") {
        setSubmitting({ busy: true });
        void result.catch(reportSubmitFailure).finally(() => {
          clearPasswordInputs();
          if (!destroyed) setSubmitting({ busy: false });
          else submitting = false;
        });
      }
    } catch {
      reportSubmitFailure();
    }
  }, signal);

  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); handleCancel(); return; }
    if (event.key !== "Tab") return;
    const focusables = controls.filter((control) => !control.disabled);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) { event.preventDefault(); dialog.focus(); }
    else if (event.shiftKey && (doc.activeElement === first || doc.activeElement === dialog)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
  }, signal);

  let redirectingFocus = false;
  doc.addEventListener("focusin", (event) => {
    if (destroyed || redirectingFocus || activeDialogs.get(doc)?.at(-1) !== dialog) return;
    if (event.target instanceof Node && dialog.contains(event.target)) return;
    redirectingFocus = true;
    try { (controls.find((control) => !control.disabled) ?? dialog).focus(); } finally { redirectingFocus = false; }
  }, signal);

  form.append(...fieldEntries.map((entry) => entry.wrapper), toggleButton, alertRegion, submitButton, cancelButton);
  dialog.append(heading, form);
  options.container.append(dialog);
  const stack = activeDialogs.get(doc) ?? [];
  stack.push(dialog);
  activeDialogs.set(doc, stack);
  openInput.focus();

  return {
    destroy() {
      if (destroyed) return;
      const shouldRestoreFocus = dialog.contains(doc.activeElement);
      destroyed = true;
      removeActiveDialog(doc, dialog);
      clearPasswordInputs();
      listeners.abort();
      dialog.remove();
      if (shouldRestoreFocus && previouslyFocused?.isConnected) previouslyFocused.focus();
    },
  };
}
