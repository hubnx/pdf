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

/** Call directly from a user gesture with finished bytes. Only the browser knows whether the file was saved. */
export function startDownload({ document, kind, bytes, baseName }: {
  document: Document;
  kind: keyof typeof formats;
  bytes: Uint8Array;
  baseName: string;
}): { started: true } {
  if (bytes.byteLength === 0) throw new DownloadError();

  let url: string | undefined;
  try {
    const { type, extension } = formats[kind];
    const stem = baseName.trim().replace(/[/\\\p{Cc}]/gu, "_") || "download";
    const blob = new Blob([new Uint8Array(bytes)], { type });
    url = URL.createObjectURL(blob);
    clickDownload({ document, url, filename: stem + extension });
    const objectUrl = url;
    setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_DELAY_MILLISECONDS);
    return { started: true };
  } catch {
    if (url !== undefined) URL.revokeObjectURL(url);
    throw new DownloadError();
  }
}
