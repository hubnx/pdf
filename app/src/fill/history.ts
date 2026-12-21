import { type FlatPdfMark, InvalidMarkError, validateFlatPdfMark } from "./marks.ts";

type HistoryOptions<State> = { initialState: State; maxDepth?: number | undefined };

function freezeNested(value: unknown) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeNested(child);
}

function frozenCopy<State>(state: State): State {
  const copy = structuredClone(state);
  freezeNested(copy);
  return copy;
}

export function createUndoRedoHistory<State>(options: HistoryOptions<State>) {
  return createHistory(options, frozenCopy);
}

function createHistory<State>(
  { initialState, maxDepth = 100 }: HistoryOptions<State>,
  snapshot: (state: State) => State,
) {
  let state = snapshot(initialState);
  const past: State[] = [];
  const future: State[] = [];

  function move(from: State[], to: State[]) {
    if (!from.length) return { changed: false, state };
    to.push(state);
    state = from.pop()!;
    return { changed: true, state };
  }

  return {
    getState: () => snapshot(state),
    push(nextState: State) {
      const next = snapshot(nextState);
      past.push(state);
      if (past.length > maxDepth) past.shift();
      future.length = 0;
      state = next;
      return state;
    },
    undo: () => move(past, future),
    redo: () => move(future, past),
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clearHistory() { past.length = future.length = 0; },
  };
}

export class MarkNotFoundError extends Error {
  readonly name = "MarkNotFoundError";
}

function indexOfMark(marks: readonly FlatPdfMark[], id: string) {
  const index = marks.findIndex(mark => mark.id === id);
  if (index === -1) throw new MarkNotFoundError(`No mark found with ID "${id}".`);
  return index;
}

function snapshotMark(marks: readonly FlatPdfMark[], mark: FlatPdfMark, previousId?: string): FlatPdfMark {
  validateFlatPdfMark(mark);
  if (mark.id !== previousId && marks.some(existing => existing.id === mark.id)) {
    throw new InvalidMarkError(`A mark with ID "${mark.id}" already exists.`);
  }
  return frozenCopy(mark);
}

export function createFlatMarksStore({ maxHistoryDepth }: { maxHistoryDepth?: number } = {}) {
  // Unchanged marks are already frozen and can be shared across edits.
  const history = createHistory<readonly FlatPdfMark[]>({
    initialState: [], maxDepth: maxHistoryDepth,
  }, Object.freeze);

  return {
    addMark(mark: FlatPdfMark) {
      const marks = history.getState();
      history.push([...marks, snapshotMark(marks, mark)]);
    },
    updateMark({ id, update }: { id: string; update: (mark: FlatPdfMark) => FlatPdfMark }) {
      const before = history.getState();
      const originalIndex = indexOfMark(before, id);
      const next = update(structuredClone(before[originalIndex]!));
      // The callback can edit the store, moving or removing the target.
      const marks = history.getState();
      const index = marks === before ? originalIndex : indexOfMark(marks, id);
      history.push(marks.with(index, snapshotMark(marks, next, id)));
    },
    removeMark(id: string) {
      const marks = history.getState();
      history.push(marks.toSpliced(indexOfMark(marks, id), 1));
    },
    listMarks({ pageNumber }: { pageNumber?: number } = {}): readonly FlatPdfMark[] {
      const marks = history.getState();
      return pageNumber === undefined ? marks : marks.filter(mark => mark.pageNumber === pageNumber);
    },
    undo: history.undo,
    redo: history.redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  };
}
