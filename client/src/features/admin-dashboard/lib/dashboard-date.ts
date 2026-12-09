const LONDON = "Europe/London";

function parts(d: Date, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: LONDON, ...opts }).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

/** "Saturday 17 October 2026" in London. */
export function londonLongDate(d: Date): string {
  const p = parts(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** "Friday" in London. */
export function londonWeekday(d: Date): string {
  return parts(d, { weekday: "long" }).weekday ?? "";
}
