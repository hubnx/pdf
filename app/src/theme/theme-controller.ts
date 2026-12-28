import { colourTokens, type ThemeName, type ThemePreference } from "./tokens.ts";

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const THEME_STORAGE_KEY = "hubnx-pdf-theme";
export const defaultThemePreference = "system";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || (typeof value === "string" && Object.hasOwn(colourTokens, value));
}

export function loadThemePreference(storage: ThemeStorage): ThemePreference {
  const stored = storage.getItem(THEME_STORAGE_KEY);
  return isThemePreference(stored) ? stored : defaultThemePreference;
}

// The window that wrote localStorage receives no storage event.
type ThemeListener = (preference: ThemePreference) => void;
const themeListeners = new WeakMap<ThemeStorage, Set<ThemeListener>>();

export function syncStoredTheme(storage: ThemeStorage, theme: ThemePreference): void {
  for (const listener of themeListeners.get(storage) ?? []) listener(theme);
}

export function resolveTheme(options: {
  preference: ThemePreference;
  systemPrefersDark: boolean;
}): ThemeName {
  if (options.preference !== "system") return options.preference;
  return options.systemPrefersDark ? "dark" : "light";
}

export function createThemeController(options: {
  storage: ThemeStorage;
  systemPrefersDark: () => boolean;
  applyTheme: (theme: ThemeName) => void;
  onPreferenceChange?: ThemeListener;
}) {
  const { storage, systemPrefersDark, applyTheme } = options;
  let preference: ThemePreference;
  try { preference = loadThemePreference(storage); } catch { preference = defaultThemePreference; }

  function currentTheme(): ThemeName {
    return resolveTheme({ preference, systemPrefersDark: systemPrefersDark() });
  }

  let resolved = currentTheme();
  applyTheme(resolved);

  function syncWithSystem(): ThemeName {
    const next = currentTheme();
    if (next !== resolved) {
      applyTheme(next);
      resolved = next;
    }
    return resolved;
  }

  function applyPreference(next: ThemePreference) {
    preference = next;
    syncWithSystem();
    options.onPreferenceChange?.(next);
  }

  const listeners = themeListeners.get(storage) ?? new Set<ThemeListener>();
  themeListeners.set(storage, listeners);
  listeners.add(applyPreference);
  return {
    getPreference: () => preference,
    getResolvedTheme: () => resolved,
    setPreference(next: ThemePreference): ThemeName {
      try { storage.setItem(THEME_STORAGE_KEY, next); } catch { /* Keep the choice for this session. */ }
      syncStoredTheme(storage, next);
      return resolved;
    },
    syncWithSystem,
    destroy() { listeners.delete(applyPreference); },
  };
}
