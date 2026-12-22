// Signatures and initials kept on this device only.
import { createStoredList, type ListLock, type ListStorage } from "../shell/stored-list.ts";
import { longestInkSide, type Ink } from "./trace.ts";

export type SignatureUse = "signature" | "initials";
/** The colour is hex. The description is what a screen reader says. */
export interface NewSignature { use: SignatureUse; description: string; colour: string; ink: Ink }
export interface SavedSignature extends NewSignature { id: string }

/** Storage holds text, so the edges are plain numbers there. */
type StoredSignature = Omit<SavedSignature, "ink"> & { ink: { edges: number[][]; width: number; height: number } };

export const signaturesStorageKey = "hubnx-pdf-signatures";

export interface Signatures {
  list(): readonly SavedSignature[];
  /** Answers null when the device wouldn't keep it. */
  keep(signature: NewSignature): Promise<SavedSignature | null>;
  remove(id: string): Promise<boolean>;
}

const isPlace = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= longestInkSide;

function isStored(value: unknown): value is StoredSignature {
  if (typeof value !== "object" || value === null) return false;
  const { id, use, description, colour, ink } = value as Record<string, unknown>;
  if (typeof id !== "string" || (use !== "signature" && use !== "initials") || typeof description !== "string") return false;
  if (typeof colour !== "string" || !/^#[0-9a-f]{6}$/i.test(colour) || typeof ink !== "object" || ink === null) return false;
  const { edges, width, height } = ink as Record<string, unknown>;
  return isPlace(width) && width > 0 && isPlace(height) && height > 0
    && Array.isArray(edges) && edges.length > 0 && edges.every((points) => Array.isArray(points) && points.length >= 6 && points.length % 2 === 0 && points.every(isPlace));
}

/** `crypto.randomUUID` is missing where the app is served without encryption, as in a home network. */
export const newSignatureId = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

const toTenth = (value: number) => Math.round(value * 10) / 10;
const fromStored = ({ ink, ...rest }: StoredSignature): SavedSignature => ({ ...rest, ink: { ...ink, edges: ink.edges.map((points) => Float32Array.from(points)) } });

export function createSignatures({ storage, locks }: { storage: ListStorage; locks: ListLock | undefined }): Signatures {
  const stored = createStoredList({
    key: signaturesStorageKey, isItem: isStored, storage, locks,
    // Only the problem's name: a signature never goes to the log.
    onProblem: (problem) => console.error("signatures.storage", problem),
  });
  return {
    list: () => stored.list().map(fromStored),
    async keep({ use, description, colour, ink: { edges, width, height } }) {
      // Copied before the wait for another tab, so what is kept is what was given.
      const item: StoredSignature = { id: newSignatureId(), use, description, colour, ink: { edges: edges.map((points) => Array.from(points, toTenth)), width, height } };
      return await stored.change((items) => [...items, item]) ? fromStored(item) : null;
    },
    remove: (id) => stored.change((items) => items.filter((item) => item.id !== id)),
  };
}
