import { makeFile } from "./download.ts";

/** What became of a file handed to the device's share sheet. A browser shares only just after a press. */
export type ShareResult = "shared" | "dismissed" | "needs-press" | "unknown";
export type ShareFile = (file: File) => Promise<ShareResult>;
/** Keeps a file for the person. "in-downloads": it's there, and the phone shows nothing of it. */
export type SaveFile = (file: File) => Promise<"saved" | "in-downloads" | "dismissed">;

/** Null where the browser can't share a PDF. */
export function browserShare(navigator: Partial<Pick<Navigator, "canShare" | "share">>): ShareFile | null {
  if (!navigator.share || !navigator.canShare) return null;
  const sample = makeFile({ kind: "pdf", baseName: "sample", bytes: new TextEncoder().encode("%PDF-1.7\n%%EOF") });
  if (!navigator.canShare({ files: [sample] })) return null;

  return async (file) => {
    try {
      // Some apps put a title or text into the message.
      await navigator.share!({ files: [file] });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "dismissed";
      if (error instanceof DOMException && error.name === "NotAllowedError") return "needs-press";
      throw error;
    }
  };
}
