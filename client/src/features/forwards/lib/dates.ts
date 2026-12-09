// Date text for the forwards page. Server dates are plain calendar days (YYYY-MM-DD / YYYY-MM), so they are
// read and formatted in UTC to stay on the same day everywhere.

function utcDate(iso: string): Date | null {
  const d = new Date(/^\d{4}-\d{2}$/.test(iso) ? `${iso}-01T00:00:00Z` : `${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parts(d: Date, timeZone: string, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone, ...opts }).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

function utcParts(iso: string, opts: Intl.DateTimeFormatOptions): Record<string, string> | null {
  const d = utcDate(iso);
  return d ? parts(d, "UTC", opts) : null;
}

/** "2027-01" -> "January". */
export function monthName(month: string): string {
  return utcParts(month, { month: "long" })?.month ?? "";
}

/** "2027-01" -> "January 2027". */
export function monthYear(month: string): string {
  const p = utcParts(month, { month: "long", year: "numeric" });
  return p ? `${p.month} ${p.year}` : "";
}

/** "2027-01" -> "Jan". */
export function monthShort(month: string): string {
  return utcParts(month, { month: "short" })?.month ?? "";
}

/** "2027-02-26" -> "26 Feb". */
export function dayMonth(iso: string): string {
  const p = utcParts(iso, { day: "numeric", month: "short" });
  return p ? `${p.day} ${p.month}` : "";
}

/** "2027-03-28" -> "28 Mar 2027". */
export function dayMonthYear(iso: string): string {
  const p = utcParts(iso, { day: "numeric", month: "short", year: "numeric" });
  return p ? `${p.day} ${p.month} ${p.year}` : "";
}

/** "2026-12-11" -> "Fri 11 Dec". */
export function weekdayDayMonth(iso: string): string {
  const p = utcParts(iso, { weekday: "short", day: "numeric", month: "short" });
  return p ? `${p.weekday} ${p.day} ${p.month}` : "";
}

/** "2027-02-26", "2027-03-28" -> "26 Feb to 28 Mar" (the hero line, no year). */
export function shortWindow(from: string, to: string): string {
  return `${dayMonth(from)} to ${dayMonth(to)}`;
}

/** "2027-02-26", "2027-03-28" -> "26 Feb to 28 Mar 2027" (the year of the end date). */
export function windowLabel(from: string, to: string): string {
  return `${dayMonth(from)} to ${dayMonthYear(to)}`;
}

/** "Thursday 10 December 2026" in London. */
export function londonLongDate(d: Date): string {
  const p = parts(d, "Europe/London", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** The current London month as "YYYY-MM". */
export function londonMonthKey(d: Date): string {
  const p = parts(d, "Europe/London", { year: "numeric", month: "2-digit" });
  return `${p.year}-${p.month}`;
}
