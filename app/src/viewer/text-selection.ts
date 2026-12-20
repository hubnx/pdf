import type { PdfTextItem } from "../document/pdf-loader.ts";

export interface ClipboardWriter {
  writeText(text: string): Promise<void>;
}

export class ClipboardWriteFailedError extends Error {
  constructor(cause: unknown) {
    super("Couldn't copy the selected text to the clipboard.", { cause });
    this.name = "ClipboardWriteFailedError";
  }
}

// Search offsets must include exactly the same separators as the selectable text.
export function* textRuns(items: readonly PdfTextItem[]) {
  for (const [index, item] of items.entries()) {
    let text = item.text;
    const next = items[index + 1];
    if (item.hasEOL) {
      text += "\n";
    } else if (next && /\S$/u.test(text) && /^\S/u.test(next.text)) {
      // A font change can split a word. Ignore gaps smaller than a tenth of an em.
      const distance = next.transform[4]! - item.transform[4]!;
      const gap = Math.abs(distance) - (distance < 0 ? next.width : item.width);
      if (Math.abs(gap) > item.height / 10) text += " ";
    }
    yield { item, text };
  }
}

export function renderAccessibleTextLayer({ container, pageNumber, textItems, pageHeight, scale }: {
  container: HTMLElement;
  pageNumber: number;
  textItems: readonly PdfTextItem[];
  pageHeight: number;
  scale: number;
}): void {
  container.replaceChildren();
  container.setAttribute("role", "region");
  container.setAttribute("aria-label", `Page ${pageNumber} text`);
  const document = container.ownerDocument;
  const context = document.createElement("canvas").getContext("2d");
  for (const { item, text } of textRuns(textItems)) {
    const span = document.createElement("span");
    span.textContent = text;
    span.dir = "auto";
    const [horizontal, vertical, , , x, y] = item.transform;
    const angle = -Math.atan2(vertical!, horizontal!);
    const font = `${item.height * scale}px sans-serif`;
    if (context) context.font = font;
    const width = context?.measureText(item.text).width;
    const stretch = width ? item.width * scale / width : 1;
    // PDF positions are baselines measured up from the bottom of the page.
    Object.assign(span.style, {
      position: "absolute", left: `${x! * scale}px`, top: `${(pageHeight - y!) * scale}px`,
      font, lineHeight: "1", whiteSpace: "pre", color: "transparent", userSelect: "text", transformOrigin: "0 0",
      transform: `rotate(${angle}rad) translateY(-80%) scaleX(${stretch})`,
    });
    container.append(span);
  }
}

export async function copySelectedText({ selection, clipboard }: {
  selection: { toString(): string } | null;
  clipboard: ClipboardWriter;
}): Promise<{ copied: boolean; characterCount: number }> {
  const text = selection?.toString();
  if (!text) return { copied: false, characterCount: 0 };
  try {
    await clipboard.writeText(text);
  } catch (cause) {
    throw new ClipboardWriteFailedError(cause);
  }
  return { copied: true, characterCount: text.length };
}
