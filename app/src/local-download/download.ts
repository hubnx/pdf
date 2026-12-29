const formats = {
  pdf: { type: "application/pdf", extension: ".pdf" },
  png: { type: "image/png", extension: ".png" },
};

// The browser can start reading the URL after the click handler returns.
const REVOKE_DELAY_MILLISECONDS = 60_000;

export class DownloadError extends Error {
  constructor() {
    super("The download couldn't start.");
    this.name = "DownloadError";
  }
}

function clickDownload({ document, url, filename }: {
  document: Document;
  url: string;
  filename: string;
}) {
  const anchor = document.createElement("a");
  try {
    anchor.download = filename;
    anchor.href = url;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
  }
}

export function makeFile({ kind, bytes, baseName }: {
  kind: keyof typeof formats;
  bytes: Uint8Array;
  baseName: string;
}): File {
  if (bytes.byteLength === 0) throw new DownloadError();
  const { type, extension } = formats[kind];
  const stem = baseName.trim().replace(/[/\\\p{Cc}]/gu, "_") || "download";
  return new File([new Uint8Array(bytes)], stem + extension, { type });
}

/** Call directly from a user gesture. Only the browser knows whether the file was saved. */
export function startDownload({ document, file }: { document: Document; file: File }): { started: true } {
  let url: string | undefined;
  try {
    url = URL.createObjectURL(file);
    clickDownload({ document, url, filename: file.name });
    const objectUrl = url;
    setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_DELAY_MILLISECONDS);
    return { started: true };
  } catch {
    if (url !== undefined) URL.revokeObjectURL(url);
    throw new DownloadError();
  }
}
