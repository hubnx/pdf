export type ThemeName = "light" | "dark";
export type ThemePreference = ThemeName | "system";

const moss = "#4a7000";
const tile = { tileBackground: moss, tileGlyph: "#ffffff" };

// Signature states always pair their colour with a word and an icon.
export const colourTokens = {
  light: {
    canvas: "#eff1ed",
    surface: "#f8f9f6",
    surfaceRaised: "#ffffff",
    border: "#cdd2c9",
    borderStrong: "#777e72",
    textPrimary: "#1a2117",
    textSecondary: "#505a4c",
    textOnAccent: "#ffffff",
    accent: moss,
    accentHover: "#385600",
    ...tile,
    focusRing: "#005bbb",
    reportValidText: "#006341",
    reportValidBackground: "#e0f6eb",
    reportWarningText: "#814800",
    reportWarningBackground: "#fff1d1",
    reportInvalidText: "#a5232c",
    reportInvalidBackground: "#ffe9e8",
  },
  dark: {
    canvas: "#121412",
    surface: "#1a1d1a",
    surfaceRaised: "#232723",
    border: "#41473f",
    borderStrong: "#858e81",
    textPrimary: "#f4f6f1",
    textSecondary: "#bdc6b8",
    textOnAccent: "#172200",
    accent: "#a8d94a",
    accentHover: "#bee969",
    ...tile,
    focusRing: "#84c4ff",
    reportValidText: "#76e1b3",
    reportValidBackground: "#10382c",
    reportWarningText: "#ffcd70",
    reportWarningBackground: "#402e10",
    reportInvalidText: "#ffa6a6",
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
