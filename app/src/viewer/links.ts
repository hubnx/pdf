/** The address when it may be opened from a PDF: a web page or an email address, never a script or a file on the device. */
export function validateExternalLinkUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return ["https:", "http:", "mailto:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}
