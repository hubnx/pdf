export type PageSelectionTarget =
  | { mode: "one"; pageNumber: number }
  | { mode: "all" }
  | { mode: "odd" }
  | { mode: "even" }
  | { mode: "chosen"; expression: string };

export class InvalidPageSelectionError extends Error {
  readonly code = "INVALID_PAGE_SELECTION" as const;
  constructor(message: string) {
    super(message);
    this.name = "InvalidPageSelectionError";
  }
}

function assertPageInRange(pageNumber: number, totalPages: number): void {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > totalPages) {
    throw new InvalidPageSelectionError(`Page ${String(pageNumber)} is outside 1-${totalPages}.`);
  }
}

function parseChosenPages(expression: string, totalPages: number): readonly number[] {
  const trimmed = expression.trim();
  if (trimmed.length === 0) throw new InvalidPageSelectionError("Page selection cannot be empty.");

  const selected = new Set<number>();
  for (const rawToken of trimmed.split(",")) {
    const token = rawToken.trim();
    if (/^\d+$/.test(token)) {
      const page = Number(token);
      assertPageInRange(page, totalPages);
      selected.add(page);
      continue;
    }

    const match = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (match === null) throw new InvalidPageSelectionError(`Invalid page token "${token}".`);

    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start > end) throw new InvalidPageSelectionError(`Reversed page range "${token}".`);
    assertPageInRange(start, totalPages);
    assertPageInRange(end, totalPages);
    for (let page = start; page <= end; page += 1) selected.add(page);
  }
  return [...selected].sort((left, right) => left - right);
}

export function expandPageSelection(options: {
  target: PageSelectionTarget;
  totalPages: number;
}): readonly number[] {
  const { target, totalPages } = options;
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new InvalidPageSelectionError(`Expected totalPages >= 1, received ${String(totalPages)}.`);
  }

  if (target.mode === "one") {
    assertPageInRange(target.pageNumber, totalPages);
    return [target.pageNumber];
  }
  if (target.mode === "chosen") return parseChosenPages(target.expression, totalPages);

  const step = target.mode === "all" ? 1 : 2;
  const first = target.mode === "even" ? 2 : 1;
  const pages: number[] = [];
  for (let page = first; page <= totalPages; page += step) pages.push(page);
  if (pages.length === 0) {
    throw new InvalidPageSelectionError(`Page selection "${target.mode}" matched no pages.`);
  }
  return pages;
}
