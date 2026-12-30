export type ThemeName = "light" | "dark";
export type ThemePreference = ThemeName | "system";

const moss = "#4a7000";
const mossOnDark = "#a8d94a";
const sharedColours = { tileBackground: moss, tileGlyph: "#ffffff", focusRingOnPaper: moss };

// Signature states always pair their colour with a word and an icon.
export const colourTokens = {
  light: {
    canvas: "#ffffff",
    surface: "#f5f5f5",
    surfaceRaised: "#ffffff",
    behindPaper: "#e5e5e5",
    border: "#e5e5e5",
    borderStrong: "#808080",
    textPrimary: "#0a0a0a",
    textSecondary: "#6c6c6c",
    textOnAccent: "#ffffff",
    accent: moss,
    accentHover: "#385600",
    ...sharedColours,
    focusRing: moss,
    reportValidText: "#166534",
    reportValidBackground: "#e0f6eb",
    reportWarningText: "#5a4300",
    reportWarningBackground: "#fff4d6",
    reportInvalidText: "#b42318",
    reportInvalidBackground: "#ffe9e8",
  },
  dark: {
    canvas: "#0a0a0a",
    surface: "#171717",
    surfaceRaised: "#262626",
    behindPaper: "#0a0a0a",
    border: "#2e2e2e",
    borderStrong: "#737373",
    textPrimary: "#fafafa",
    textSecondary: "#a1a1a1",
    textOnAccent: "#0a0a0a",
    accent: mossOnDark,
    accentHover: "#bee969",
    ...sharedColours,
    focusRing: mossOnDark,
    reportValidText: "#44c166",
    reportValidBackground: "#10382c",
    reportWarningText: "#f6e3a8",
    reportWarningBackground: "#3a3016",
    reportInvalidText: "#ff6467",
    reportInvalidBackground: "#431e23",
  },
} as const satisfies Record<ThemeName, Record<string, string>>;

export const typographyTokens = {
  fontFamilySans: "system-ui, sans-serif",
  fontFamilyMono: "ui-monospace, monospace",
  fontSizeXs: "0.75rem",
  fontSizeSm: "0.875rem",
  fontSizeMd: "1rem",
  fontSizeLg: "1.125rem",
  fontSizeXl: "1.25rem",
  fontSize2xl: "1.5rem",
  lineHeightTight: "1.25",
  lineHeightNormal: "1.5",
  fontWeightRegular: "400",
  fontWeightMedium: "500",
  fontWeightSemibold: "600",
  fontWeightBold: "700",
} as const;

export const spacingTokens = {
  spacingXs: "0.25rem",
  spacingSm: "0.5rem",
  spacingMd: "1rem",
  spacingLg: "1.5rem",
  spacingXl: "2rem",
  spacing2xl: "3rem",
} as const;

export const radiusTokens = {
  radiusSm: "0.25rem",
  radiusMd: "0.5rem",
  radiusLg: "0.75rem",
} as const;

export const focusTokens = {
  focusRingWidth: "3px",
  focusRingOffset: "2px",
} as const;

export function toCssCustomProperties(theme: ThemeName): Record<string, string> {
  const tokens = {
    ...colourTokens[theme],
    ...typographyTokens,
    ...spacingTokens,
    ...radiusTokens,
    ...focusTokens,
  };
  const properties: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokens)) {
    const cssName = name.replace(/([A-Z]|\d+)/g, "-$1").toLowerCase();
    properties[`--hubnx-${cssName}`] = value;
  }
  return properties;
}
