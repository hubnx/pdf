import {
  expandPageSelection,
  InvalidPageSelectionError,
  type PageSelectionTarget,
} from "../placement/page-selection.ts";

type PrintSelectionPreview =
  | { kind: "ready"; pageNumbers: readonly number[]; count: number }
  | { kind: "invalid"; code: InvalidPageSelectionError["code"] };

export function previewPrintSelection({
  pageCount,
  choice = { mode: "all" },
}: {
  pageCount: number;
  choice?: PageSelectionTarget;
}): PrintSelectionPreview {
  try {
    const pageNumbers = expandPageSelection({ target: choice, totalPages: pageCount });
    return { kind: "ready", pageNumbers, count: pageNumbers.length };
  } catch (error) {
    if (error instanceof InvalidPageSelectionError) return { kind: "invalid", code: error.code };
    throw error;
  }
}
