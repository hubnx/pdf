import { decodePngHeader, pngHeaderByteLength } from "./png-export.ts";

const signatureKinds = ["drawn", "typed", "photo", "stamp"] as const;
export type SavedSignatureKind = (typeof signatureKinds)[number];

export interface SavedSignatureRecord {
  id: string;
  label: string;
  kind: SavedSignatureKind;
  pngBase64: string;
  width: number;
  height: number;
  createdAtIso: string;
}

export type NewSignature = Omit<SavedSignatureRecord, "id"> & { id?: never };

interface SignatureUpdate {
  id: string;
  changes: Partial<NewSignature>;
}

export interface LocalKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MAX_SAVED_SIGNATURES = 25;
export const MAX_SIGNATURE_PNG_BASE64_LENGTH = 512 * 1024;

export class SignatureStoreLimitError extends Error {
  override name = "SignatureStoreLimitError";
}

export class InvalidSignatureRecordError extends Error {
  override name = "InvalidSignatureRecordError";
}

// One write keeps each signature together with its label even if storage fills up.
const storageKey = "hubnx-pdf.signatures.v1";
const headerBase64Length = Math.ceil(pngHeaderByteLength / 3) * 4;

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function checkedRecord(record: SavedSignatureRecord): SavedSignatureRecord {
  if (!hasText(record?.id)) {
    throw new InvalidSignatureRecordError("A signature needs an ID.");
  }
  const { id, label, kind, pngBase64, width, height, createdAtIso } = record;
  if (!hasText(label)) throw new InvalidSignatureRecordError("Enter a signature label.");
  if (!signatureKinds.includes(kind) || !hasText(createdAtIso)) {
    throw new InvalidSignatureRecordError("A signature needs a known kind and a creation date.");
  }
  if (!hasText(pngBase64)) {
    throw new InvalidSignatureRecordError("The signature image is empty.");
  }
  try {
    const header = atob(pngBase64.slice(0, headerBase64Length));
    decodePngHeader(Uint8Array.from(header, byte => byte.charCodeAt(0)));
  } catch (cause) {
    throw new InvalidSignatureRecordError("The signature image has a damaged PNG header.", { cause });
  }
  if (
    !Number.isSafeInteger(width) || width <= 0 ||
    !Number.isSafeInteger(height) || height <= 0
  ) {
    throw new InvalidSignatureRecordError("The signature needs a positive pixel width and height.");
  }
  // A caller may also hold the original photo or pen strokes. Keep only the signature.
  return { id, label, kind, pngBase64, width, height, createdAtIso };
}

export function createLocalSignatureStore({
  storage,
  maxRecords = MAX_SAVED_SIGNATURES,
  maxPngBase64Length = MAX_SIGNATURE_PNG_BASE64_LENGTH,
}: {
  storage: LocalKeyValueStorage;
  maxRecords?: number;
  maxPngBase64Length?: number;
}) {
  if (
    !Number.isSafeInteger(maxRecords) || maxRecords < 0 ||
    !Number.isSafeInteger(maxPngBase64Length) || maxPngBase64Length < 0
  ) {
    throw new SignatureStoreLimitError("Signature limits must be non-negative whole numbers.");
  }

  function read(): SavedSignatureRecord[] {
    const stored = storage.getItem(storageKey);
    if (stored === null) return [];
    let records: unknown;
    try {
      records = JSON.parse(stored);
    } catch (cause) {
      throw new InvalidSignatureRecordError("Cannot read the saved signatures.", { cause });
    }
    if (!Array.isArray(records)) {
      throw new InvalidSignatureRecordError("The saved signature list is invalid.");
    }
    return records.map(checkedRecord);
  }

  function write(records: SavedSignatureRecord[]): void {
    storage.setItem(storageKey, JSON.stringify(records));
  }

  let pending: Promise<unknown> = Promise.resolve();
  function change<T>(apply: () => T): Promise<T> {
    if (navigator.locks) return navigator.locks.request(storageKey, async () => apply());
    // Without cross-window locks, keep this store's writes in order even after a failure.
    const next = pending.then(apply, apply);
    pending = next;
    return next;
  }

  function save(input: NewSignature | SignatureUpdate): Promise<SavedSignatureRecord> {
    return change(() => {
      const records = read();
      let record: SavedSignatureRecord;
      if (input.id === undefined) {
        if (records.length >= maxRecords) {
          throw new SignatureStoreLimitError("Remove a saved signature before adding another.");
        }
        record = checkedRecord({ ...input, id: crypto.randomUUID() });
        records.push(record);
      } else {
        // Merge only the edited fields into the latest copy. Another tab may have changed or deleted it.
        const index = records.findIndex(saved => saved.id === input.id);
        if (index < 0) throw new InvalidSignatureRecordError("This signature was not found.");
        record = checkedRecord({ ...records[index]!, ...input.changes });
        records[index] = record;
      }
      if (record.pngBase64.length > maxPngBase64Length) {
        throw new SignatureStoreLimitError("The signature image is too large. Try a smaller image.");
      }
      write(records);
      return record;
    });
  }

  return {
    list(): readonly SavedSignatureRecord[] {
      return read();
    },

    get(id: string): SavedSignatureRecord | null {
      return read().find(record => record.id === id) ?? null;
    },

    save,

    rename({ id, label }: { id: string; label: string }): Promise<SavedSignatureRecord> {
      return save({ id, changes: { label } });
    },

    remove(id: string): Promise<boolean> {
      return change(() => {
        const records = read();
        const index = records.findIndex(record => record.id === id);
        if (index < 0) return false;
        records.splice(index, 1);
        write(records);
        return true;
      });
    },

    clear(): Promise<void> {
      return change(() => write([]));
    },
  };
}
