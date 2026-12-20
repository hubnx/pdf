import { PdfIncorrectPasswordError, PdfPasswordRequiredError } from "../document/pdf-errors.ts";
import type { LoadedPdfDocument } from "../document/pdf-loader.ts";

export type PasswordPromptState =
  | { status: "idle" }
  | { status: "prompting"; attemptCount: number; lastErrorMessage: string | null }
  | { status: "submitting" }
  | { status: "unlocked"; document: LoadedPdfDocument }
  | { status: "cancelled" };

type OpenOptions = { bytes: Uint8Array; password?: string };

export function createPasswordPromptController({ openDocument, maxAttempts = 5 }: {
  openDocument: (options: OpenOptions) => Promise<LoadedPdfDocument>;
  maxAttempts?: number;
}) {
  let state: PasswordPromptState = { status: "idle" };
  let pendingBytes: Uint8Array | undefined;

  function transition(next: PasswordPromptState) {
    state = Object.freeze(next);
    return state;
  }

  async function attempt(options: OpenOptions, attemptCount: number): Promise<PasswordPromptState> {
    const submitting = transition({ status: "submitting" });
    pendingBytes = undefined;
    let document: LoadedPdfDocument;
    try {
      document = await openDocument(options);
    } catch (error) {
      const expectedError = options.password === undefined ? PdfPasswordRequiredError : PdfIncorrectPasswordError;
      if (!(error instanceof expectedError)) {
        if (state === submitting) transition({ status: "idle" });
        throw error;
      }
      if (state !== submitting) return { status: "cancelled" };
      const incorrect = error instanceof PdfIncorrectPasswordError;
      if (incorrect) attemptCount++;
      let lastErrorMessage = incorrect ? error.userMessage : null;
      if (attemptCount >= maxAttempts) lastErrorMessage = "Too many attempts. Reopen the PDF to try again.";
      else pendingBytes = options.bytes;
      return transition({ status: "prompting", attemptCount, lastErrorMessage });
    }
    // Cancel or a new open may have superseded this request.
    if (state !== submitting) {
      await document.destroy();
      return { status: "cancelled" };
    }
    return transition({ status: "unlocked", document });
  }

  return {
    getState: () => state,
    open: (bytes: Uint8Array) => attempt({ bytes }, 0),
    async submitPassword(password: string): Promise<PasswordPromptState> {
      if (state.status !== "prompting" || !pendingBytes) return state;
      if (!password) return transition({ ...state, lastErrorMessage: "Enter a password." });
      return attempt({ bytes: pendingBytes, password }, state.attemptCount);
    },
    cancel(): PasswordPromptState {
      pendingBytes = undefined;
      return transition({ status: "cancelled" });
    },
  };
}
