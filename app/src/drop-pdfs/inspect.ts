import { DEFAULT_MAX_PDF_BYTES, hasPdfHeader } from "../document/pdf-loader.ts";

const FIRST_BLOCK_BYTES = 4 * 1024;

type Inspection =
  | { kind: "candidate"; file: File }
  | { kind: "refused"; file: File; reason: "empty" | "too-large" | "not-pdf" | "unreadable" };

async function inspectFile(file: File, maxBytes: number): Promise<Inspection> {
  if (file.size === 0) return { kind: "refused", file, reason: "empty" };
  if (file.size > maxBytes) return { kind: "refused", file, reason: "too-large" };

  let block: ArrayBuffer;
  try {
    block = await file.slice(0, FIRST_BLOCK_BYTES).arrayBuffer();
  } catch {
    return { kind: "refused", file, reason: "unreadable" };
  }
  return hasPdfHeader(new Uint8Array(block))
    ? { kind: "candidate", file }
    : { kind: "refused", file, reason: "not-pdf" };
}

export async function inspectDroppedFiles({
  files, maxBytes = DEFAULT_MAX_PDF_BYTES,
}: {
  files: readonly File[];
  maxBytes?: number;
}): Promise<Inspection[]> {
  const results: Inspection[] = [];
  for (const file of files) results.push(await inspectFile(file, maxBytes));
  return results;
}
