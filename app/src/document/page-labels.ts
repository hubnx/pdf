import { assertPageInRange, type LoadedPdfDocument } from "./pdf-loader.ts";

/** Labels can repeat and contain markup. Use them only as display text. */
export async function readPageLabels({ document }: {
  document: Pick<LoadedPdfDocument, "pageCount" | "getPageLabels">;
}) {
  const { pageCount } = document;
  const labels = await document.getPageLabels?.();

  return function labelFor(pageNumber: number): string {
    assertPageInRange(pageNumber, pageCount);
    return labels?.[pageNumber - 1] || String(pageNumber);
  };
}
