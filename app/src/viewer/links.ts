import type { LoadedPdfDocument } from "../document/pdf-loader.ts";

export type PdfPageLink =
  | { kind: "internal"; rect: [number, number, number, number]; targetPageNumber: number }
  | { kind: "external"; rect: [number, number, number, number]; url: string };

export function validateExternalLinkUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    // PDF link annotations can carry executable or local-file schemes; allow only web links.
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export async function resolveDestinationPage(document: LoadedPdfDocument, destination: unknown): Promise<number | null> {
  if (destination == null) return null;
  try {
    const page = await document.resolveDestinationPageNumber(destination);
    return page !== null && Number.isInteger(page) && page >= 1 && page <= document.pageCount ? page : null;
  } catch (cause) {
    console.error("pdf.destination_resolution_failed", cause);
    throw cause;
  }
}

export async function extractPageLinks(options: {
  document: LoadedPdfDocument;
  pageNumber: number;
}): Promise<readonly PdfPageLink[]> {
  const { document, pageNumber } = options;
  const annotations = await (await document.getPage(pageNumber)).getAnnotations();
  const links: PdfPageLink[] = [];

  for (const annotation of annotations) {
    if (annotation.subtype !== "Link") continue;
    const rect: [number, number, number, number] = [...annotation.rect];

    if (annotation.url !== undefined) {
      const url = validateExternalLinkUrl(annotation.url);
      if (url !== null) links.push({ kind: "external", rect, url });
    } else if (annotation.destination !== undefined) {
      const targetPageNumber = await resolveDestinationPage(document, annotation.destination);
      if (targetPageNumber !== null) links.push({ kind: "internal", rect, targetPageNumber });
    }
  }

  return links;
}
