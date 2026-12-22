/** The address when it may be opened from a PDF: a web page or an email address, never a script or a file on the device. */
export function validateExternalLinkUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return ["https:", "http:", "mailto:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Makes a link on a page ask first, in every way a person can open one but the browser's own menu. */
export function askOnUse(link: HTMLAnchorElement, ask: () => void): void {
  const askInstead = (event: MouseEvent) => { event.preventDefault(); ask(); };
  link.addEventListener("click", askInstead);
  // The middle button opens a new tab without a click event.
  link.addEventListener("auxclick", (event) => { if (event.button === 1) askInstead(event); });
  // Dropped on the browser's tabs, a link would open without the question.
  link.draggable = false;
}
