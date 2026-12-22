import type { LoadedPdfDocument } from "../document/pdf-loader.ts";
import { computePrintPageStyle } from "../viewer/page-renderer.ts";

export async function buildPrintPlan({ document, pageNumbers }: {
  document: Pick<LoadedPdfDocument, "getPage">;
  pageNumbers: readonly number[];
}) {
  if (pageNumbers.length === 0) throw new RangeError("Select at least one page to print.");

  const pages = [];
  for (const pageNumber of pageNumbers) {
    const page = await document.getPage(pageNumber);
    // The viewport already accounts for the page's rotation.
    const { width, height } = page.getViewport({ scale: 1 });
    const style = computePrintPageStyle({ pageWidthPoints: width, pageHeightPoints: height });
    pages.push({ pageNumber, style });
  }
  return { pages };
}
