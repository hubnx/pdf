import type { LoadedPdfDocument } from "../document/pdf-loader.ts";
import { textRuns } from "./text-selection.ts";

export interface SearchOptions {
  query: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface SearchMatch {
  matchIndex: number;
  pageNumber: number;
  startOffset: number;
  endOffset: number;
  matchedText: string;
  snippet: string;
}

interface PageText { pageNumber: number; text: string }

export async function extractDocumentPagesText({ document }: {
  document: LoadedPdfDocument;
}): Promise<readonly PageText[]> {
  const pages: PageText[] = [];
  for (let pageNumber = 1; pageNumber <= document.pageCount; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const items = await page.getTextItems();
    let text = "";
    for (const run of textRuns(items)) text += run.text;
    pages.push({ pageNumber, text });
  }
  return pages;
}

const wordCharacter = String.raw`[\p{L}\p{M}\p{N}\p{Pc}]`;
const snippetContext = 40;

export function searchPagesText({ pages, search }: {
  pages: readonly PageText[];
  search: SearchOptions;
}): readonly SearchMatch[] {
  if (!search.query.trim()) return [];
  const literal = search.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = search.wholeWord ? `(?<!${wordCharacter})${literal}(?!${wordCharacter})` : literal;
  const expression = new RegExp(pattern, search.caseSensitive ? "gu" : "giu");
  const matches: SearchMatch[] = [];
  for (const { pageNumber, text } of pages) {
    for (const match of text.matchAll(expression)) {
      const startOffset = match.index;
      const matchedText = match[0];
      const endOffset = startOffset + matchedText.length;
      matches.push({
        matchIndex: matches.length, pageNumber, startOffset, endOffset, matchedText,
        snippet: text.slice(Math.max(0, startOffset - snippetContext), endOffset + snippetContext).trim(),
      });
    }
  }
  return matches;
}

export function createSearchNavigator(matches: readonly SearchMatch[]) {
  let index = 0;
  const current = () => matches[index] ?? null;

  function jumpTo(target: number) {
    if (!matches.length) return null;
    index = ((target % matches.length) + matches.length) % matches.length;
    return current();
  }

  return { current, next: () => jumpTo(index + 1), previous: () => jumpTo(index - 1), jumpTo };
}
