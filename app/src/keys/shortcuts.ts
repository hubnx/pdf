// One keyboard-shortcut table for the whole app so shortcuts never drift or clash silently.

export type ShortcutPlatform = "mac" | "other";
export type ShortcutModifier = "primary" | "shift" | "alt";
export type ShortcutScope = "global" | "viewer" | "editing";

export type ShortcutId =
  | "open-file" | "save-file" | "save-file-as" | "print-file" | "close-file" | "open-settings" | "toggle-sidebar"
  | "find" | "find-next" | "find-previous"
  | "zoom-in" | "zoom-out" | "zoom-actual-size" | "zoom-fit-width" | "zoom-fit-page"
  | "next-page" | "previous-page" | "first-page" | "last-page"
  | "undo" | "redo" | "copy" | "paste" | "delete-selected" | "cancel-action";

export type ShortcutBinding = {
  readonly id: ShortcutId;
  readonly key: string;
  readonly modifiers: readonly ShortcutModifier[];
  readonly scope: ShortcutScope;
  readonly allowInTextInput: boolean;
  readonly description: string;
};

export type ShortcutClash = {
  readonly platform: ShortcutPlatform;
  readonly combo: string;
  readonly firstId: ShortcutId;
  readonly secondId: ShortcutId;
};

export type KeyEventLike = {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

function binding(entry: ShortcutBinding): ShortcutBinding {
  return Object.freeze({ ...entry, modifiers: Object.freeze([...entry.modifiers]) });
}

export const keyboardShortcuts: readonly ShortcutBinding[] = Object.freeze([
  binding({ id: "open-file", key: "o", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Open a PDF file" }),
  binding({ id: "save-file", key: "s", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Save the PDF" }),
  binding({ id: "save-file-as", key: "s", modifiers: ["primary", "shift"], scope: "global", allowInTextInput: true, description: "Save a copy of the PDF" }),
  binding({ id: "print-file", key: "p", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Print the PDF" }),
  binding({ id: "close-file", key: "w", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Close the current PDF" }),
  binding({ id: "open-settings", key: ",", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Open settings" }),
  binding({ id: "toggle-sidebar", key: "b", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Toggle the sidebar" }),
  binding({ id: "find", key: "f", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Find text in the PDF" }),
  binding({ id: "find-next", key: "g", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Jump to the next search match" }),
  binding({ id: "find-previous", key: "g", modifiers: ["primary", "shift"], scope: "global", allowInTextInput: true, description: "Jump to the previous search match" }),
  binding({ id: "zoom-in", key: "=", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Zoom in" }),
  binding({ id: "zoom-out", key: "-", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Zoom out" }),
  binding({ id: "zoom-actual-size", key: "0", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Zoom to actual size" }),
  binding({ id: "zoom-fit-width", key: "1", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Zoom to fit page width" }),
  binding({ id: "zoom-fit-page", key: "2", modifiers: ["primary"], scope: "global", allowInTextInput: true, description: "Zoom to fit whole page" }),
  binding({ id: "next-page", key: "PageDown", modifiers: [], scope: "viewer", allowInTextInput: false, description: "Go to the next page" }),
  binding({ id: "previous-page", key: "PageUp", modifiers: [], scope: "viewer", allowInTextInput: false, description: "Go to the previous page" }),
  binding({ id: "first-page", key: "Home", modifiers: [], scope: "viewer", allowInTextInput: false, description: "Go to the first page" }),
  binding({ id: "last-page", key: "End", modifiers: [], scope: "viewer", allowInTextInput: false, description: "Go to the last page" }),
  binding({ id: "undo", key: "z", modifiers: ["primary"], scope: "editing", allowInTextInput: false, description: "Undo the last change" }),
  binding({ id: "redo", key: "z", modifiers: ["primary", "shift"], scope: "editing", allowInTextInput: false, description: "Redo the last undone change" }),
  binding({ id: "copy", key: "c", modifiers: ["primary"], scope: "editing", allowInTextInput: false, description: "Copy the selected item" }),
  binding({ id: "paste", key: "v", modifiers: ["primary"], scope: "editing", allowInTextInput: false, description: "Paste the copied item" }),
  binding({ id: "delete-selected", key: "Delete", modifiers: [], scope: "editing", allowInTextInput: false, description: "Delete the selected item" }),
  binding({ id: "cancel-action", key: "Escape", modifiers: [], scope: "global", allowInTextInput: true, description: "Cancel the current action" }),
]);

type CanonicalModifier = "Control" | "Alt" | "Shift" | "Meta";
const canonicalModifierOrder: readonly CanonicalModifier[] = ["Control", "Alt", "Shift", "Meta"];
const displayModifierOrder: readonly ShortcutModifier[] = ["primary", "alt", "shift"];
const macModifierLabels: Record<ShortcutModifier, string> = { primary: "⌘", alt: "⌥", shift: "⇧" };
const otherModifierLabels: Record<ShortcutModifier, string> = { primary: "Ctrl", alt: "Alt", shift: "Shift" };
const readableKeyLabels: Record<string, string> = { PageDown: "Page Down", PageUp: "Page Up", " ": "Space" };

function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

function resolveModifier(modifier: ShortcutModifier, platform: ShortcutPlatform): CanonicalModifier {
  if (modifier === "primary") return platform === "mac" ? "Meta" : "Control";
  return modifier === "alt" ? "Alt" : "Shift";
}

function scopesOverlap(first: ShortcutScope, second: ShortcutScope): boolean {
  return first === second || first === "global" || second === "global";
}

function normalizeEventCombo(event: KeyEventLike): string {
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Control");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  parts.push(normalizeKey(event.key));
  return parts.join("+");
}

export function normalizeShortcutCombo(options: {
  key: string;
  modifiers: readonly ShortcutModifier[];
  platform: ShortcutPlatform;
}): string {
  const present = new Set(options.modifiers.map((modifier) => resolveModifier(modifier, options.platform)));
  const ordered = canonicalModifierOrder.filter((modifier) => present.has(modifier));
  return [...ordered, normalizeKey(options.key)].join("+");
}

export function findShortcutClashes(options: {
  shortcuts: readonly ShortcutBinding[];
  platform: ShortcutPlatform;
}): ShortcutClash[] {
  const entries = options.shortcuts.map((entry) => ({
    binding: entry,
    combo: normalizeShortcutCombo({ key: entry.key, modifiers: entry.modifiers, platform: options.platform }),
  }));
  const clashes: ShortcutClash[] = [];
  for (let firstIndex = 0; firstIndex < entries.length; firstIndex++) {
    const first = entries[firstIndex];
    if (!first) continue;
    for (let secondIndex = firstIndex + 1; secondIndex < entries.length; secondIndex++) {
      const second = entries[secondIndex];
      if (!second) continue;
      const sameId = first.binding.id === second.binding.id;
      const overlappingCombo =
        first.combo === second.combo && scopesOverlap(first.binding.scope, second.binding.scope);
      if (sameId || overlappingCombo) {
        clashes.push({
          platform: options.platform,
          combo: first.combo,
          firstId: first.binding.id,
          secondId: second.binding.id,
        });
      }
    }
  }
  return clashes;
}

export function matchKeyboardEvent(options: {
  event: KeyEventLike;
  platform: ShortcutPlatform;
  activeScope: ShortcutScope;
  isTextInput: boolean;
  shortcuts?: readonly ShortcutBinding[];
}): ShortcutBinding | null {
  const eventCombo = normalizeEventCombo(options.event);
  for (const entry of options.shortcuts ?? keyboardShortcuts) {
    if (entry.scope !== "global" && entry.scope !== options.activeScope) continue;
    if (options.isTextInput && !entry.allowInTextInput) continue;
    if (normalizeShortcutCombo({ key: entry.key, modifiers: entry.modifiers, platform: options.platform }) === eventCombo) {
      return entry;
    }
  }
  return null;
}

export function formatShortcutLabel(options: {
  binding: ShortcutBinding;
  platform: ShortcutPlatform;
}): string {
  const { binding: entry, platform } = options;
  const present = new Set(entry.modifiers);
  const modifierLabels = platform === "mac" ? macModifierLabels : otherModifierLabels;
  const parts = displayModifierOrder
    .filter((modifier) => present.has(modifier))
    .map((modifier) => modifierLabels[modifier]);
  const keyLabel = readableKeyLabels[entry.key] ?? (entry.key.length === 1 ? entry.key.toUpperCase() : entry.key);
  parts.push(keyLabel);
  return platform === "mac" ? parts.join("") : parts.join("+");
}
