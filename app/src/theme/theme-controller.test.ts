import { expect, test } from "vitest";
import { InvalidColourError, parseHexColour } from "./contrast.ts";
import { createThemeController, resolveTheme } from "./theme-controller.ts";
import type { ThemeName } from "./tokens.ts";

function setup(stored?: string) {
  const items = new Map<string, string>();
  if (stored !== undefined) items.set("hubnx-pdf-theme", stored);
  const system = { prefersDark: false };
  const applied: ThemeName[] = [];
  const options = {
    storage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    },
    systemPrefersDark: () => system.prefersDark,
    applyTheme: (theme: ThemeName) => applied.push(theme),
  };
  return { system, applied, items, create: () => createThemeController(options) };
}

test("system follows the OS while an explicit preference overrides it", () => {
  expect(resolveTheme({ preference: "system", systemPrefersDark: false })).toBe("light");
  expect(resolveTheme({ preference: "system", systemPrefersDark: true })).toBe("dark");
  expect(resolveTheme({ preference: "light", systemPrefersDark: true })).toBe("light");
  expect(resolveTheme({ preference: "dark", systemPrefersDark: false })).toBe("dark");
});

test("a new controller applies the system theme and follows changes without saving a choice", () => {
  const { system, applied, items, create } = setup();
  const controller = create();
  expect(controller.getPreference()).toBe("system");
  expect(controller.getResolvedTheme()).toBe("light");
  expect(applied).toEqual(["light"]);
  system.prefersDark = true;
  expect(controller.syncWithSystem()).toBe("dark");
  expect(controller.getResolvedTheme()).toBe("dark");
  expect(applied).toEqual(["light", "dark"]);
  expect(items.size).toBe(0);
});

for (const choice of ["light", "dark"] as const) {
  test(`${choice} persists across restarts until system is selected again`, () => {
    const { system, applied, items, create } = setup();
    const opposite = choice === "light" ? "dark" : "light";
    system.prefersDark = opposite === "dark";
    const controller = create();
    expect(controller.setPreference(choice)).toBe(choice);
    expect(items.get("hubnx-pdf-theme")).toBe(choice);
    expect(applied.at(-1)).toBe(choice);

    const restored = create();
    expect(restored.getPreference()).toBe(choice);
    expect(restored.getResolvedTheme()).toBe(choice);
    expect(restored.syncWithSystem()).toBe(choice);
    expect(restored.setPreference("system")).toBe(opposite);
    expect(items.get("hubnx-pdf-theme")).toBe("system");
    expect(applied.at(-1)).toBe(opposite);
  });
}

test.each(["", "DARK", "auto", "unknown"])("invalid stored value %j falls back to system", (stored) => {
  const { system, create } = setup(stored);
  system.prefersDark = true;
  const controller = create();
  expect(controller.getPreference()).toBe("system");
  expect(controller.getResolvedTheme()).toBe("dark");
  system.prefersDark = false;
  expect(controller.syncWithSystem()).toBe("light");
});

test.each(["", "green", "123456", "#12", "#1234", "#12345g", "#12345678", "#fff "])(
  "invalid hex colour %j fails loudly",
  (hex) => {
    expect(() => parseHexColour(hex)).toThrow(InvalidColourError);
  },
);
