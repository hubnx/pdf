export class InvalidColourError extends Error {
  constructor(hex: string) {
    super(`Expected a colour in #RGB or #RRGGBB format, received "${hex}".`);
    this.name = "InvalidColourError";
  }
}

export function parseHexColour(hex: string): { red: number; green: number; blue: number } {
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) {
    throw new InvalidColourError(hex);
  }

  const digits = hex.slice(1);
  const full = digits.length === 3 ? digits.replace(/./g, "$&$&") : digits;
  return {
    red: Number.parseInt(full.slice(0, 2), 16),
    green: Number.parseInt(full.slice(2, 4), 16),
    blue: Number.parseInt(full.slice(4, 6), 16),
  };
}

function linearChannel(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { red, green, blue } = parseHexColour(hex);
  return (
    0.2126 * linearChannel(red) +
    0.7152 * linearChannel(green) +
    0.0722 * linearChannel(blue)
  );
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const foreground = relativeLuminance(foregroundHex);
  const background = relativeLuminance(backgroundHex);
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}
