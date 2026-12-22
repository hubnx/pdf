import { open } from "node:fs/promises";
import { format, isAbsolute, parse } from "node:path";

export class SignedCopyError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = new.target.name;
  }
}

export class SignedCopyExistsError extends SignedCopyError {
  constructor() {
    super("That name is already in use beside the original. Nothing was overwritten.");
  }
}

/** Only the native owner supplies the opened file's path and the final, already signed bytes. */
export async function saveSignedCopy({ originalPath, signedBytes }: {
  originalPath: string;
  signedBytes: Uint8Array;
}): Promise<string> {
  if (!isAbsolute(originalPath)) {
    throw new SignedCopyError("Saving a signed copy requires the full path to the original.");
  }
  if (signedBytes.byteLength === 0) {
    throw new SignedCopyError("The signed copy is empty. Nothing was saved.");
  }

  const { root, dir, base, name, ext } = parse(originalPath);
  const stem = ext.toLowerCase() === ".pdf" ? name : base;
  const copyPath = format({ root, dir, base: `${stem} (signed).pdf` });
  const file = await open(copyPath, "wx", 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new SignedCopyExistsError();
    if (error.code === "ENOENT") throw new SignedCopyError("The original folder couldn't be found.");
    throw new SignedCopyError("Couldn't create a signed copy beside the original.");
  });

  try {
    try {
      await file.writeFile(signedBytes);
    } finally {
      await file.close();
    }
  } catch {
    // Removing by name could delete a different file put there after we opened ours.
    throw new SignedCopyError("Couldn't finish saving. The signed copy may be incomplete.");
  }
  return copyPath;
}
