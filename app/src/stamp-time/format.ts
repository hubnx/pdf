import type { StampContent } from "../placement/stamps.ts";

type WordStamp = Extract<StampContent, { kind: "word-stamp" }>;

export function createStampFormatter({
  locale,
  timeZone,
  dateStyle = "medium",
}: {
  locale?: string;
  timeZone?: string;
  dateStyle?: "short" | "medium" | "long";
} = {}) {
  const formatter = new Intl.DateTimeFormat(locale, { timeZone, dateStyle, timeStyle: "short" });

  return (stamp: WordStamp): WordStamp => ({
    ...stamp,
    formattedDateTime: formatter.format(Date.parse(stamp.timestampIso)),
  });
}
