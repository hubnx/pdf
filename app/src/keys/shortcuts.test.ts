import { expect, test } from "vitest";
import {
  findShortcutClashes,
  formatShortcutLabel,
  keyboardShortcuts,
  matchKeyboardEvent,
  normalizeShortcutCombo,
  type KeyEventLike,
  type ShortcutBinding,
  type ShortcutId,
} from "./shortcuts.ts";

const expectedShortcutIds: Record<ShortcutId, true> = {
  "open-file": true, "save-file": true, "save-file-as": true, "print-file": true, "close-file": true,
  "open-settings": true, "toggle-sidebar": true, find: true, "find-next": true, "find-previous": true,
  "zoom-in": true, "zoom-out": true, "zoom-actual-size": true, "zoom-fit-width": true, "zoom-fit-page": true,
  "next-page": true, "previous-page": true, "first-page": true, "last-page": true,
  undo: true, redo: true, copy: true, paste: true, "delete-selected": true, "cancel-action": true,
};

function keyEvent(overrides: Partial<KeyEventLike> & { key: string }): KeyEventLike {
  return { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...overrides };
}

function bindingById(id: ShortcutId): ShortcutBinding {
  const found = keyboardShortcuts.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing shortcut binding: ${id}`);
  return found;
}

test("canonical shortcut table has no clashes on mac or other and covers every R1 action once", () => {
  expect(findShortcutClashes({ shortcuts: keyboardShortcuts, platform: "mac" })).toEqual([]);
  expect(findShortcutClashes({ shortcuts: keyboardShortcuts, platform: "other" })).toEqual([]);

  const ids = keyboardShortcuts.map((entry) => entry.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect([...ids].sort()).toEqual(Object.keys(expectedShortcutIds).sort());
  for (const entry of keyboardShortcuts) {
    expect(entry.description.trim().length).toBeGreaterThan(0);
  }
});

test("normalizeShortcutCombo resolves primary per platform, orders modifiers canonically, and lowercases letters", () => {
  expect(normalizeShortcutCombo({ key: "Z", modifiers: ["shift", "primary"], platform: "mac" })).toBe("Shift+Meta+z");
  expect(normalizeShortcutCombo({ key: "Z", modifiers: ["shift", "primary"], platform: "other" })).toBe("Control+Shift+z");
  expect(normalizeShortcutCombo({ key: "S", modifiers: ["shift", "alt", "primary"], platform: "other" })).toBe("Control+Alt+Shift+s");
  expect(normalizeShortcutCombo({ key: "PageDown", modifiers: [], platform: "mac" })).toBe("PageDown");
});

test("findShortcutClashes catches same-scope, global-overlap, case-insensitive, and duplicate-id conflicts", () => {
  const sameScope: ShortcutBinding[] = [
    { id: "next-page", key: "n", modifiers: ["primary"], scope: "viewer", allowInTextInput: false, description: "Next" },
    { id: "previous-page", key: "n", modifiers: ["primary"], scope: "viewer", allowInTextInput: false, description: "Previous" },
  ];
  expect(findShortcutClashes({ shortcuts: sameScope, platform: "other" })).toEqual([
    { platform: "other", combo: "Control+n", firstId: "next-page", secondId: "previous-page" },
  ]);

  const globalOverlap: ShortcutBinding[] = [
    { id: "save-file", key: "s", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Save" },
    { id: "zoom-in", key: "S", modifiers: ["primary"], scope: "viewer", allowInTextInput: true, description: "Zoom" },
  ];
  expect(findShortcutClashes({ shortcuts: globalOverlap, platform: "mac" })).toEqual([
    { platform: "mac", combo: "Meta+s", firstId: "save-file", secondId: "zoom-in" },
  ]);

  const duplicateIds: ShortcutBinding[] = [
    { id: "find", key: "f", modifiers: ["primary"], scope: "viewer", allowInTextInput: true, description: "Find" },
    { id: "find", key: "k", modifiers: ["primary"], scope: "editing", allowInTextInput: true, description: "Find again" },
  ];
  expect(findShortcutClashes({ shortcuts: duplicateIds, platform: "other" })).toEqual([
    { platform: "other", combo: "Control+f", firstId: "find", secondId: "find" },
  ]);
});

test("findShortcutClashes allows the same combo on non-overlapping viewer and editing scopes", () => {
  const disjoint: ShortcutBinding[] = [
    { id: "next-page", key: "Delete", modifiers: [], scope: "viewer", allowInTextInput: false, description: "Next page" },
    { id: "delete-selected", key: "Delete", modifiers: [], scope: "editing", allowInTextInput: false, description: "Delete selected" },
  ];
  expect(findShortcutClashes({ shortcuts: disjoint, platform: "mac" })).toEqual([]);
  expect(findShortcutClashes({ shortcuts: disjoint, platform: "other" })).toEqual([]);
});

test("matchKeyboardEvent maps primary per platform and rejects the wrong primary modifier", () => {
  const metaS = keyEvent({ key: "s", metaKey: true });
  const ctrlS = keyEvent({ key: "s", ctrlKey: true });
  const shiftMetaS = keyEvent({ key: "S", metaKey: true, shiftKey: true });

  expect(matchKeyboardEvent({ event: metaS, platform: "mac", activeScope: "viewer", isTextInput: false })?.id).toBe("save-file");
  expect(matchKeyboardEvent({ event: ctrlS, platform: "mac", activeScope: "viewer", isTextInput: false })).toBeNull();
  expect(matchKeyboardEvent({ event: ctrlS, platform: "other", activeScope: "viewer", isTextInput: false })?.id).toBe("save-file");
  expect(matchKeyboardEvent({ event: metaS, platform: "other", activeScope: "viewer", isTextInput: false })).toBeNull();
  expect(matchKeyboardEvent({ event: shiftMetaS, platform: "mac", activeScope: "viewer", isTextInput: false })?.id).toBe("save-file-as");
});

test("matchKeyboardEvent respects activeScope and guards text inputs without blocking Escape or save", () => {
  const deleteKey = keyEvent({ key: "Delete" });
  const pageDown = keyEvent({ key: "PageDown" });
  const escapeKey = keyEvent({ key: "Escape" });
  const ctrlS = keyEvent({ key: "s", ctrlKey: true });
  const ctrlZ = keyEvent({ key: "z", ctrlKey: true });

  expect(matchKeyboardEvent({ event: deleteKey, platform: "other", activeScope: "viewer", isTextInput: false })).toBeNull();
  expect(matchKeyboardEvent({ event: deleteKey, platform: "other", activeScope: "editing", isTextInput: false })?.id).toBe("delete-selected");
  expect(matchKeyboardEvent({ event: pageDown, platform: "other", activeScope: "editing", isTextInput: false })).toBeNull();
  expect(matchKeyboardEvent({ event: pageDown, platform: "other", activeScope: "viewer", isTextInput: false })?.id).toBe("next-page");

  expect(matchKeyboardEvent({ event: deleteKey, platform: "other", activeScope: "editing", isTextInput: true })).toBeNull();
  expect(matchKeyboardEvent({ event: pageDown, platform: "other", activeScope: "viewer", isTextInput: true })).toBeNull();
  expect(matchKeyboardEvent({ event: ctrlZ, platform: "other", activeScope: "editing", isTextInput: true })).toBeNull();
  expect(matchKeyboardEvent({ event: escapeKey, platform: "other", activeScope: "editing", isTextInput: true })?.id).toBe("cancel-action");
  expect(matchKeyboardEvent({ event: ctrlS, platform: "other", activeScope: "editing", isTextInput: true })?.id).toBe("save-file");
});

test("formatShortcutLabel renders readable labels for macOS and Windows/Linux", () => {
  const altBinding: ShortcutBinding = {
    id: "open-file", key: "o", modifiers: ["alt", "primary"], scope: "global", allowInTextInput: true, description: "Open",
  };
  expect(formatShortcutLabel({ binding: bindingById("save-file-as"), platform: "mac" })).toBe("⌘⇧S");
  expect(formatShortcutLabel({ binding: bindingById("save-file-as"), platform: "other" })).toBe("Ctrl+Shift+S");
  expect(formatShortcutLabel({ binding: bindingById("open-file"), platform: "mac" })).toBe("⌘O");
  expect(formatShortcutLabel({ binding: bindingById("open-file"), platform: "other" })).toBe("Ctrl+O");
  expect(formatShortcutLabel({ binding: altBinding, platform: "mac" })).toBe("⌘⌥O");
  expect(formatShortcutLabel({ binding: altBinding, platform: "other" })).toBe("Ctrl+Alt+O");
  expect(formatShortcutLabel({ binding: bindingById("next-page"), platform: "mac" })).toBe("Page Down");
  expect(formatShortcutLabel({ binding: bindingById("cancel-action"), platform: "other" })).toBe("Escape");
});
