import { expect, test } from "vitest";
import { createFlatMarksStore, createUndoRedoHistory, MarkNotFoundError } from "./history.ts";
import { InvalidMarkError } from "./marks.ts";

const dot = {
  kind: "dot" as const, id: "a", pageNumber: 1, colourHex: "#ffffff", centre: { x: 0.2, y: 0.3 }, radiusRatio: 0.01,
};

test("undo and redo restore exact snapshots and pushing clears redo", () => {
  const store = createFlatMarksStore();
  const moved = { ...dot, pageNumber: 2 };
  store.addMark(dot);
  store.updateMark({ id: dot.id, update: mark => ({ ...mark, pageNumber: 2 }) });
  store.removeMark(dot.id);
  expect(store.listMarks()).toEqual([]);
  expect(store.undo()).toEqual({ changed: true, state: [moved] });
  expect(store.undo()).toEqual({ changed: true, state: [dot] });
  expect(store.redo()).toEqual({ changed: true, state: [moved] });
  expect(store.canRedo()).toBe(true);
  const other = { ...dot, id: "b" };
  store.addMark(other);
  expect(store.canRedo()).toBe(false);
  expect(store.redo()).toEqual({ changed: false, state: [moved, other] });
  expect(store.listMarks({ pageNumber: 1 })).toEqual([other]);
});

test("history respects maxDepth without losing current state", () => {
  const history = createUndoRedoHistory({ initialState: 0, maxDepth: 2 });
  for (const value of [1, 2, 3]) history.push(value);
  expect(history.getState()).toBe(3);
  expect(history.undo().state).toBe(2);
  expect(history.undo().state).toBe(1);
  expect(history.undo()).toEqual({ changed: false, state: 1 });
  history.redo();
  history.clearHistory();
  expect(history.getState()).toBe(2);
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(false);
});

test("getState returns frozen copies of nested objects, including after undo", () => {
  const initialState = { centre: { ...dot.centre } };
  const history = createUndoRedoHistory({ initialState });
  const next = { centre: { x: 0.5, y: 0.6 } };
  history.push(next);
  const state = history.getState();
  expect(state).not.toBe(next);
  expect(state.centre).not.toBe(next.centre);
  expect(history.getState()).not.toBe(state);
  expect(Object.isFrozen(state)).toBe(true);
  expect(() => { state.centre.x = 1; }).toThrow(TypeError);
  history.undo();
  expect(() => { history.getState().centre.y = 1; }).toThrow(TypeError);
  expect(history.getState()).toEqual(initialState);
  expect(history.redo().state).toEqual(next);
});

test("adding an existing ID on another page refuses the edit and keeps redo", () => {
  const store = createFlatMarksStore();
  store.addMark(dot);
  store.removeMark(dot.id);
  store.undo();
  expect(() => store.addMark({ ...dot, pageNumber: 2 })).toThrow(/already exists/);
  expect(store.listMarks()).toEqual([dot]);
  expect(store.redo().state).toEqual([]);
});

test("renaming a mark to another mark's ID fails without adding an undo step", () => {
  const store = createFlatMarksStore();
  const other = { ...dot, id: "b" };
  store.addMark(dot);
  store.addMark(other);
  expect(() => store.updateMark({
    id: dot.id, update: mark => ({ ...mark, id: other.id }),
  })).toThrow(/already exists/);
  expect(store.listMarks()).toEqual([dot, other]);
  expect(store.undo().state).toEqual([dot]);
});

test("an update follows its mark by ID and preserves edits made during the callback", () => {
  const store = createFlatMarksStore();
  const other = { ...dot, id: "b" };
  store.addMark(dot);
  store.addMark(other);
  store.updateMark({ id: other.id, update(mark) {
    store.removeMark(dot.id);
    return { ...mark, pageNumber: 2 };
  } });
  expect(store.listMarks()).toEqual([{ ...other, pageNumber: 2 }]);
  expect(store.undo().state).toEqual([other]);
  expect(store.undo().state).toEqual([dot, other]);
});

test("updating or removing an unknown mark ID fails loudly", () => {
  const store = createFlatMarksStore();
  expect(() => store.updateMark({ id: "missing", update: () => dot })).toThrow(MarkNotFoundError);
  expect(() => store.removeMark("missing")).toThrow(MarkNotFoundError);
  expect(store.canUndo()).toBe(false);
});

test("caller mutations and rejected edits cannot change saved marks or history", () => {
  const store = createFlatMarksStore();
  const centre = { ...dot.centre };
  store.addMark({ ...dot, centre });
  centre.x = 1;
  expect(() => store.addMark({ ...dot, radiusRatio: 0 })).toThrow(InvalidMarkError);
  expect(() => store.updateMark({ id: dot.id, update(mark) {
    if (mark.kind === "dot") mark.centre.y = NaN;
    return mark;
  } })).toThrow(InvalidMarkError);
  expect(store.listMarks()).toEqual([dot]);
  expect(store.undo().state).toEqual([]);
});
