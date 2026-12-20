import type { ThemeName, ThemePreference } from "./tokens.ts";

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const preferenceKey = "hubnx-pdf-theme";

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
}) {
  const { storage, systemPrefersDark, applyTheme } = options;
  const stored = storage.getItem(preferenceKey);
  let preference: ThemePreference = stored === "light" || stored === "dark" ? stored : "system";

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

  return {
    getPreference: () => preference,
    getResolvedTheme: () => resolved,
    setPreference(next: ThemePreference): ThemeName {
      storage.setItem(preferenceKey, next);
      preference = next;
      return syncWithSystem();
    },
    syncWithSystem,
  };
}
