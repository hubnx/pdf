import { expect, test } from "vitest";
import {
  type AppSettings, defaultSettings, InvalidSettingError, loadSettings, mergeSettings,
  resetSettings, saveSettings, SETTINGS_SCHEMA_VERSION, SETTINGS_STORAGE_KEY,
  type SettingsStorage, validateSettingsPatch,
} from "./settings.ts";

function createStorage(): SettingsStorage {
  const items = new Map<string, string>();
  return {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
  };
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

test("defaults use B-LT and leave automatic refresh and default app registration off", () => {
  expect(Object.isFrozen(defaultSettings)).toBe(true);
  expect(defaultSettings).toStrictEqual({
    theme: "system",
    defaultSignatureInk: "black",
    defaultPadesLevel: "B-LT",
    customTimestampServerUrl: null,
    refuseSigningWithoutRevocationCheck: false,
    verificationTimeMode: "current-time",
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
  expect(JSON.parse(storage.getItem("hubnx-pdf-settings")!)).toEqual({ version: 1, settings: choices });
  expect(loadSettings({ storage })).toEqual(choices);
  expect(resetSettings({ storage })).toBe(defaultSettings);
  expect(loadSettings({ storage })).toEqual(defaultSettings);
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

test("loading keeps known choices, fills missing defaults and drops unrelated fields", () => {
  const storage = createStorage();
  const settings = { defaultPadesLevel: "B-T", defaultSignatureInk: "red", theme: "light" };
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
    version: SETTINGS_SCHEMA_VERSION,
    settings: { ...settings, password: "secret" },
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
  ["verificationTimeMode", "now"],
  ["refuseSigningWithoutRevocationCheck", 0],
  ["refreshTrustListsAutomatically", "false"],
  ["isDefaultPdfApp", null],
];

test.each(invalidValues)("loading replaces only invalid %s (%j)", (field, value) => {
  const storage = createStorage();
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
    version: SETTINGS_SCHEMA_VERSION,
    settings: { ...choices, [field]: value },
  }));
  expect(loadSettings({ storage })).toEqual({ ...choices, [field]: defaultSettings[field] });
});

test.each(invalidValues)("merge and save refuse invalid %s (%j)", (field, value) => {
  const storage = createStorage();
  const patch = { [field]: value };
  const error = expect.objectContaining({ name: "InvalidSettingError", field });
  expect(() => mergeSettings({ current: choices, patch })).toThrow(error);
  expect(() => saveSettings({ storage, settings: { ...choices, ...patch } })).toThrow(error);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
});

test("save requires a complete settings object and never persists extra fields", () => {
  const storage = createStorage();
  const incomplete = { theme: "dark" } as AppSettings;
  const extra = { ...choices, password: "secret" };
  expect(() => saveSettings({ storage, settings: incomplete })).toThrow(InvalidSettingError);
  expect(() => saveSettings({ storage, settings: extra })).toThrow(InvalidSettingError);
  expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
});
