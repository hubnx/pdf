import type { SignatureCheckEntry, VerificationTimeMode } from "../report/types.ts";
import { signatureInkHex, type SignatureInkColour } from "../signature/ink-colours.ts";
import {
  defaultThemePreference, isThemePreference, loadThemePreference, syncStoredTheme, THEME_STORAGE_KEY, type ThemeStorage,
} from "../theme/theme-controller.ts";
import type { ThemePreference } from "../theme/tokens.ts";

export type SettingsStorage = ThemeStorage & Pick<Storage, "removeItem">;
export type PadesLevel = NonNullable<SignatureCheckEntry["padesLevel"]>;

export interface AppSettings {
  theme: ThemePreference;
  defaultSignatureInk: SignatureInkColour;
  defaultPadesLevel: PadesLevel;
  customTimestampServerUrl: string | null;
  refuseSigningWithoutRevocationCheck: boolean;
  verificationTimeMode: VerificationTimeMode;
  refreshTrustListsAutomatically: boolean;
  isDefaultPdfApp: boolean;
}

export const SETTINGS_STORAGE_KEY = "hubnx-pdf-settings";
export const SETTINGS_SCHEMA_VERSION = 1;

export const defaultSettings: Readonly<AppSettings> = Object.freeze({
  theme: defaultThemePreference,
  defaultSignatureInk: "black",
  defaultPadesLevel: "B-LT",
  customTimestampServerUrl: null,
  refuseSigningWithoutRevocationCheck: false,
  verificationTimeMode: "now",
  refreshTrustListsAutomatically: false,
  isDefaultPdfApp: false,
});

export class InvalidSettingError extends Error {
  readonly field: keyof AppSettings;

  constructor(field: keyof AppSettings) {
    super(`Invalid value for ${field}.`);
    this.name = "InvalidSettingError";
    this.field = field;
  }
}

const fields = Object.keys(defaultSettings) as (keyof AppSettings)[];
const padesLevels: readonly PadesLevel[] = ["B-B", "B-T", "B-LT", "B-LTA"];

function isValid(field: keyof AppSettings, value: unknown): boolean {
  switch (field) {
    case "theme":
      return isThemePreference(value);
    case "defaultSignatureInk":
      return typeof value === "string" && Object.hasOwn(signatureInkHex, value);
    case "defaultPadesLevel":
      return padesLevels.some(level => level === value);
    case "customTimestampServerUrl": {
      if (value === null) return true;
      if (typeof value !== "string") return false;
      const url = URL.parse(value);
      return url?.protocol === "https:" && !url.password;
    }
    case "verificationTimeMode":
      return value === "now" || value === "signing-time";
    case "refuseSigningWithoutRevocationCheck":
    case "refreshTrustListsAutomatically":
    case "isDefaultPdfApp":
      return typeof value === "boolean";
  }
}

function validateFields({ settings, onInvalid }: {
  settings: Partial<AppSettings>;
  onInvalid: "throw" | "skip";
}): Partial<AppSettings> {
  const validated = { ...settings };
  if (typeof validated.customTimestampServerUrl === "string") {
    validated.customTimestampServerUrl = validated.customTimestampServerUrl.trim();
  }
  for (const field of Object.keys(validated) as (keyof AppSettings)[]) {
    if (Object.hasOwn(defaultSettings, field) && isValid(field, validated[field])) continue;
    if (onInvalid === "throw") throw new InvalidSettingError(field);
    delete validated[field];
  }
  return validated;
}

export function validateSettingsPatch(patch: Partial<AppSettings>): Partial<AppSettings> {
  return validateFields({ settings: patch, onInvalid: "throw" });
}

export function mergeSettings({ current, patch }: {
  current: AppSettings;
  patch: Partial<AppSettings>;
}): Readonly<AppSettings> {
  return Object.freeze({ ...current, ...validateSettingsPatch(patch) });
}

function readStoredSettings(storage: SettingsStorage): Partial<AppSettings> | null {
  const raw = storage.getItem(SETTINGS_STORAGE_KEY);
  if (raw === null) return null;

  let stored: { settings?: Partial<AppSettings> } | null;
  try {
    stored = JSON.parse(raw);
  } catch {
    return null;
  }
  const settings = stored?.settings;
  if (!settings || typeof settings !== "object") return null;
  return validateFields({ settings, onInvalid: "skip" });
}

export function loadSettings({ storage }: { storage: SettingsStorage }): Readonly<AppSettings> {
  const settings = readStoredSettings(storage);
  const theme = loadThemePreference(storage);
  if (!settings && theme === defaultSettings.theme) return defaultSettings;
  return Object.freeze({ ...defaultSettings, ...settings, theme });
}

export function saveSettings({ storage, settings }: {
  storage: SettingsStorage;
  settings: AppSettings;
}): Readonly<AppSettings> {
  for (const field of fields) {
    if (!Object.hasOwn(settings, field)) throw new InvalidSettingError(field);
  }
  const validated = mergeSettings({ current: defaultSettings, patch: settings });
  const { theme, ...otherSettings } = validated;
  const raw = JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: otherSettings });
  // Commit signing safeguards last so they survive even if restoring the theme fails.
  const previousTheme = storage.getItem(THEME_STORAGE_KEY);
  storage.setItem(THEME_STORAGE_KEY, theme);
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, raw);
  } catch (error) {
    if (previousTheme === null) storage.removeItem(THEME_STORAGE_KEY);
    else storage.setItem(THEME_STORAGE_KEY, previousTheme);
    throw error;
  }
  syncStoredTheme(storage, theme);
  return validated;
}

export function resetSettings({ storage }: { storage: SettingsStorage }): Readonly<AppSettings> {
  saveSettings({ storage, settings: defaultSettings });
  return defaultSettings;
}
