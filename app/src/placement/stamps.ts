import type { SignatureInkColour } from "../signature/ink-colours.ts";
import { isBlankText } from "../signature/type.ts";

export type WordStampPreset = "Approved" | "Draft" | "Reviewed" | "Confidential" | "Custom";

export type StampContent =
  | { kind: "picture-seal"; label: string; imageAssetId: string }
  | {
      kind: "word-stamp";
      preset: WordStampPreset;
      heading: string;
      signerName: string;
      timestampIso: string;
      formattedDateTime: string;
      inkColour: SignatureInkColour;
    };

export class InvalidStampError extends Error {
  readonly code = "INVALID_STAMP" as const;
  constructor(message: string) {
    super(message);
    this.name = "InvalidStampError";
  }
}

export function createWordStampContent(options: {
  preset: WordStampPreset;
  customHeading?: string;
  signerName: string;
  now: Date;
  inkColour: SignatureInkColour;
}): StampContent {
  const signerName = options.signerName.trim();
  if (isBlankText(signerName)) {
    throw new InvalidStampError("Word stamp signer name cannot be blank.");
  }
  if (Number.isNaN(options.now.getTime())) {
    throw new InvalidStampError("Word stamp timestamp must be a valid Date.");
  }

  const heading =
    options.preset === "Custom" ? (options.customHeading ?? "").trim() : options.preset;
  if (isBlankText(heading)) {
    throw new InvalidStampError("Custom word stamp heading cannot be blank.");
  }

  const timestampIso = options.now.toISOString();
  return {
    kind: "word-stamp",
    preset: options.preset,
    heading,
    signerName,
    timestampIso,
    formattedDateTime: `${timestampIso.slice(0, 10)} ${timestampIso.slice(11, 16)} UTC`,
    inkColour: options.inkColour,
  };
}
