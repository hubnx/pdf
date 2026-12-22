export type CapturedDropItem =
  | { readonly kind: "file"; readonly file: File }
  | { readonly kind: "refused"; readonly reason: "not-file" | "directory" | "unavailable" | "empty" };

function captureItem(item: DataTransferItem): CapturedDropItem {
  if (item.kind !== "file") return { kind: "refused", reason: "not-file" };
  if (item.webkitGetAsEntry?.()?.isDirectory) return { kind: "refused", reason: "directory" };

  const file = item.getAsFile();
  return file ? { kind: "file", file } : { kind: "refused", reason: "unavailable" };
}

// The browser can revoke access to the drag data as soon as the drop handler returns.
export function captureDrop({ transfer }: { transfer: DataTransfer | null }): readonly CapturedDropItem[] {
  const items = transfer?.items;
  if (items?.length) return Array.from(items, captureItem);

  const files = transfer?.files;
  if (!files?.length) return [{ kind: "refused", reason: "empty" }];
  return Array.from(files, file => ({ kind: "file", file }));
}
