import { expect, expectTypeOf, test } from "vitest";
import type { VerificationTimeMode } from "../report/types.ts";
import { createThemeController, THEME_STORAGE_KEY } from "../theme/theme-controller.ts";
import {
  type AppSettings, defaultSettings, InvalidSettingError, loadSettings, mergeSettings,
  resetSettings, saveSettings, SETTINGS_SCHEMA_VERSION, SETTINGS_STORAGE_KEY,
  type SettingsStorage, validateSettingsPatch,
} from "./settings.ts";

function createStorage() {
  const items = new Map<string, string>();
  const storage: SettingsStorage & { failOn?: string } = {
    getItem: key => items.get(key) ?? null,
    setItem(key, value) {
      if (key === storage.failOn) throw new Error("Write failed");
      items.set(key, value);
    },
    removeItem: key => items.delete(key),
  };
  return storage;
}

const choices: AppSettings = {
  theme: "dark",
  defaultSignatureInk: "blue",
  defaultPadesLevel: "B-LTA",
  customTimestampServerUrl: "https://tsa.example/sign",
  refuseSigningWithoutRevocationCheck: true,
  verificationTimeMode: "signing-time",
  refreshTrustListsAutomatically: true,
  isDefaultPdfApp: true,
};

test("defaults use B-LT and check signatures at the current time", () => {
  expectTypeOf(defaultSettings.verificationTimeMode).toEqualTypeOf<VerificationTimeMode>();
  expect(Object.isFrozen(defaultSettings)).toBe(true);
  expect(defaultSettings).toStrictEqual({
    theme: "system",
    defaultSignatureInk: "black",
    defaultPadesLevel: "B-LT",
    customTimestampServerUrl: null,
    refuseSigningWithoutRevocationCheck: false,
    verificationTimeMode: "now",
    refreshTrustListsAutomatically: false,
    isDefaultPdfApp: false,
  });
});

test("missing or malformed data returns defaults without writing to storage", () => {
  const storage = createStorage();
  expect(loadSettings({ storage })).toBe(defaultSettings);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
  storage.setItem(SETTINGS_STORAGE_KEY, "{");
  expect(loadSettings({ storage })).toBe(defaultSettings);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBe("{");
});

test("all choices survive a restart and reset persists the defaults", () => {
  const storage = createStorage();
  const settings = { ...choices, customTimestampServerUrl: `  ${choices.customTimestampServerUrl}  ` };
  const saved = saveSettings({ storage, settings });
  expect(saved).toEqual(choices);
  expect(Object.isFrozen(saved)).toBe(true);
  const { theme, ...otherChoices } = choices;
  expect(storage.getItem("hubnx-pdf-theme")).toBe(theme);
  expect(JSON.parse(storage.getItem("hubnx-pdf-settings")!)).toEqual({ version: 1, settings: otherChoices });
  expect(loadSettings({ storage })).toEqual(choices);
  expect(resetSettings({ storage })).toBe(defaultSettings);
  expect(loadSettings({ storage })).toEqual(defaultSettings);
});

test.each(["save", "reset"])("a failed theme write during %s keeps the revocation safeguard enabled", action => {
  const storage = createStorage();
  saveSettings({ storage, settings: choices });
  storage.failOn = THEME_STORAGE_KEY;
  const settings = { ...choices, theme: "light", refuseSigningWithoutRevocationCheck: false } as const;
  expect(() => action === "reset" ? resetSettings({ storage }) : saveSettings({ storage, settings })).toThrow("Write failed");
  expect(loadSettings({ storage })).toEqual(choices);
});

test.each([null, "light"])("a failed settings write preserves the previous theme %j", previous => {
  const storage = createStorage();
  if (previous) storage.setItem(THEME_STORAGE_KEY, previous);
  storage.failOn = SETTINGS_STORAGE_KEY;
  expect(() => saveSettings({ storage, settings: choices })).toThrow("Write failed");
  expect(storage.getItem(THEME_STORAGE_KEY)).toBe(previous);
});

test("settings and the theme controller share one preference across saves and resets", () => {
  const storage = createStorage();
  const applied: string[] = [];
  const controller = createThemeController({
    storage, systemPrefersDark: () => false, applyTheme: theme => applied.push(theme),
  });
  const second = createThemeController({ storage, systemPrefersDark: () => true, applyTheme: () => {} });
  controller.setPreference("light");
  expect(second.getResolvedTheme()).toBe("light");
  expect(loadSettings({ storage }).theme).toBe("light");
  storage.setItem(SETTINGS_STORAGE_KEY, "{");
  expect(loadSettings({ storage }).theme).toBe("light");

  saveSettings({ storage, settings: choices });
  expect(controller.getPreference()).toBe("dark");
  expect(applied.at(-1)).toBe("dark");
  expect(controller.getResolvedTheme()).toBe("dark");
  expect(second.getResolvedTheme()).toBe("dark");
  second.destroy();
  resetSettings({ storage });
  expect(second.getPreference()).toBe("dark");
  expect(controller.getPreference()).toBe("system");
  expect(applied.at(-1)).toBe("light");
  expect(controller.getResolvedTheme()).toBe("light");
});

test("patches trim HTTPS URLs without changing the input or unrelated settings", () => {
  const patch = { customTimestampServerUrl: "  https://tsa.example  " };
  expect(validateSettingsPatch(patch)).toEqual({ customTimestampServerUrl: "https://tsa.example" });
  expect(patch.customTimestampServerUrl).toBe("  https://tsa.example  ");
  const merged = mergeSettings({ current: choices, patch });
  expect(merged).toEqual({ ...choices, customTimestampServerUrl: "https://tsa.example" });
  expect(Object.isFrozen(merged)).toBe(true);
  const cleared = mergeSettings({ current: merged, patch: { customTimestampServerUrl: null } });
  expect(cleared.customTimestampServerUrl).toBeNull();
});

test("loading fills defaults and ignores the old theme field and unrelated fields", () => {
  const storage = createStorage();
  const settings = { defaultPadesLevel: "B-T", defaultSignatureInk: "red" };
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
    version: SETTINGS_SCHEMA_VERSION,
    settings: { ...settings, theme: "light", password: "secret" },
  }));
  const loaded = loadSettings({ storage });
  expect(loaded).toStrictEqual({ ...defaultSettings, ...settings });
  expect(Object.isFrozen(loaded)).toBe(true);
});

const invalidValues: [keyof AppSettings, unknown][] = [
  ["customTimestampServerUrl", "http://tsa.example"],
  ["customTimestampServerUrl", "javascript:alert(1)"],
  ["customTimestampServerUrl", "not-a-url"],
  ["customTimestampServerUrl", ""],
  ["customTimestampServerUrl", "https://user:password@tsa.example"],
  ["customTimestampServerUrl", 42],
  ["defaultPadesLevel", "B-INVALID"],
  ["theme", "auto"],
  ["defaultSignatureInk", "green"],
  ["verificationTimeMode", "current-time"],
  ["refuseSigningWithoutRevocationCheck", 0],
  ["refreshTrustListsAutomatically", "false"],
  ["isDefaultPdfApp", null],
];

test.each(invalidValues)("loading replaces only invalid %s (%j)", (field, value) => {
  const storage = createStorage();
  const { theme, ...settings } = { ...choices, [field]: value };
  storage.setItem("hubnx-pdf-theme", theme);
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings }));
  expect(loadSettings({ storage })).toEqual({ ...choices, [field]: defaultSettings[field] });
});

test.each(invalidValues)("merge and save refuse invalid %s (%j)", (field, value) => {
  const storage = createStorage();
  const patch = { [field]: value };
  const error = expect.objectContaining({ name: "InvalidSettingError", field });
  expect(() => mergeSettings({ current: choices, patch })).toThrow(error);
  expect(() => saveSettings({ storage, settings: { ...choices, ...patch } })).toThrow(error);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
  expect(storage.getItem("hubnx-pdf-theme")).toBeNull();
});

test("save requires a complete settings object and never persists extra fields", () => {
  const storage = createStorage();
  const incomplete = { theme: "dark" } as AppSettings;
  const extra = { ...choices, password: "secret" };
  expect(() => saveSettings({ storage, settings: incomplete })).toThrow(InvalidSettingError);
  expect(() => saveSettings({ storage, settings: extra })).toThrow(InvalidSettingError);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
});
