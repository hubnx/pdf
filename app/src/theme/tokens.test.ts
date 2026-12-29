// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { expect, onTestFinished, test } from "vitest";
import { contrastRatio, parseHexColour, relativeLuminance } from "./contrast.ts";
import { colourTokens, toCssCustomProperties } from "./tokens.ts";

test("decision 14 fixes both accents and keeps the green tile and white glyph across themes", () => {
  expect(colourTokens.light.accent).toBe("#4a7000");
  expect(colourTokens.dark.accent).toBe("#a8d94a");
  for (const colours of Object.values(colourTokens)) {
    expect(colours.tileBackground).toBe("#4a7000");
    expect(colours.tileGlyph).toBe("#ffffff");
  }
});

test("WCAG luminance uses linear sRGB and contrast is independent of colour order", () => {
  expect(parseHexColour("#aB3")).toEqual({ red: 170, green: 187, blue: 51 });
  expect(relativeLuminance("#ff0000")).toBeCloseTo(0.2126, 6);
  expect(relativeLuminance("#808080")).toBeCloseTo(0.215861, 6);
  expect(relativeLuminance("#0a0a0a")).toBeCloseTo(0.003035, 6);
  expect(contrastRatio("#ffffff", "#000000")).toBe(21);
  expect(contrastRatio("#000000", "#ffffff")).toBe(21);
  expect(contrastRatio("#808080", "#808080")).toBe(1);
});

const accents = Object.values(colourTokens).map(({ accent }) => parseHexColour(accent));

for (const theme of ["light", "dark"] as const) {
  const colours = colourTokens[theme];
  const reportPairs = [
    [colours.reportValidText, colours.reportValidBackground],
    [colours.reportWarningText, colours.reportWarningBackground],
    [colours.reportInvalidText, colours.reportInvalidBackground],
  ] as const;

  test(`${theme} focus stays visible on white PDF paper`, () => {
    const style = document.createElement("style");
    style.textContent = stylesheet + readFileSync(`${import.meta.dirname}/../reader/reader.css`, "utf8");
    const viewer = document.createElement("div");
    viewer.className = "pdfViewer";
    viewer.dataset.theme = theme;
    const page = document.createElement("div");
    page.className = "page";
    viewer.append(page);
    document.body.append(style, viewer);
    onTestFinished(() => { style.remove(); viewer.remove(); });
    const ring = (element: HTMLElement) => getComputedStyle(element).getPropertyValue("--hubnx-focus-ring");
    expect(ring(viewer)).toBe(colours.focusRing);
    const paperRing = ring(page);
    expect(paperRing).toBe(colours.focusRingOnPaper);
    expect(contrastRatio(paperRing, "#ffffff")).toBeGreaterThanOrEqual(3);
  });

  test(`${theme} text, controls and focus meet WCAG 2.2 AA and decision 14 on every ground`, () => {
    const minimumAccent = theme === "light" ? 5.02 : 9.14;
    for (const ground of [colours.canvas, colours.surface, colours.surfaceRaised]) {
      expect(contrastRatio(colours.accent, ground)).toBeGreaterThanOrEqual(minimumAccent);
      expect(contrastRatio(colours.accentHover, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colours.textPrimary, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colours.textSecondary, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colours.focusRing, ground)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(colours.borderStrong, ground)).toBeGreaterThanOrEqual(3);
    }
    expect(contrastRatio(colours.tileGlyph, colours.tileBackground)).toBeGreaterThanOrEqual(5.8);
    expect(contrastRatio(colours.textOnAccent, colours.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colours.textOnAccent, colours.accentHover)).toBeGreaterThanOrEqual(4.5);
    for (const [text, background] of reportPairs) {
      expect(contrastRatio(text, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test(`neither brand accent marks a signature state in the ${theme} report`, () => {
    for (const colour of reportPairs.flat()) {
      expect(accents).not.toContainEqual(parseHexColour(colour));
    }
  });
}

const stylesheet = readFileSync(`${import.meta.dirname}/tokens.css`, "utf8");

function propertiesFor(...matchingSelectors: string[]) {
  const properties: Record<string, string> = {};
  for (const [, selectors = "", body = ""] of stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const ruleSelectors = selectors.trim().split(/\s*,\s*/);
    if (!ruleSelectors.some((selector) => matchingSelectors.includes(selector))) continue;
    for (const declaration of body.split(";")) {
      const [name, value] = declaration.trim().split(":");
      if (name?.startsWith("--hubnx-")) properties[name] = value?.trim() ?? "";
    }
  }
  return properties;
}

test("CSS custom properties match every token and default to light", () => {
  expect(propertiesFor(":root")).toEqual(toCssCustomProperties("light"));
  for (const theme of ["light", "dark"] as const) {
    const selector = `[data-theme="${theme}"]`;
    const expected = toCssCustomProperties(theme);
    expect(propertiesFor(selector)).toEqual(expected);
    expect(propertiesFor(":root", selector)).toEqual(expected);
  }
});
