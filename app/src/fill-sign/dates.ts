const pad = (value: number) => String(value).padStart(2, "0");
const inOrder = (separator: string, ...parts: ("year" | "month" | "day")[]) => (date: Date) => {
  const numbers = { year: String(date.getFullYear()), month: pad(date.getMonth() + 1), day: pad(date.getDate()) };
  return parts.map((part) => numbers[part]).join(separator);
};

// The reader's own ways first, then the ones a form from elsewhere may ask for.
const writers = {
  local: (date: Date, locale?: string) => new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).format(date),
  medium: (date: Date, locale?: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date),
  long: (date: Date, locale?: string) => new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(date),
  iso: inOrder("-", "year", "month", "day"),
  "month-first": inOrder("/", "month", "day", "year"),
  "day-first": inOrder("/", "day", "month", "year"),
} satisfies Record<string, (date: Date, locale?: string) => string>;

export type DateStyle = keyof typeof writers;

export const writeDate = ({ date, style, locale }: { date: Date; style: DateStyle; locale?: string }) => writers[style](date, locale);

/** The styles that write this date differently, so no two choices look the same. */
export function dateChoices({ date, locale }: { date: Date; locale?: string }): { style: DateStyle; text: string }[] {
  const seen = new Set<string>();
  return (Object.keys(writers) as DateStyle[])
    .map((style) => ({ style, text: writers[style](date, locale) }))
    .filter(({ text }) => !seen.has(text) && seen.add(text));
}
