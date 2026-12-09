/**
 * Date helpers for the Hotel Only / Flight Only pages. Pure calendar arithmetic on
 * YYYY-MM-DD strings (no time zones, no ICU), so results are identical everywhere.
 */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function parse(iso: string | null | undefined): { y: number; m: number; d: number } | null {
  const [y, m, d] = (iso ?? "").substring(0, 10).split("-").map(Number);
  if (!y || !m || !d || m > 12 || d > 31) return null;
  return { y, m, d };
}

/** The first 10 characters of an ISO date or date-time, when it is a real date. */
export function isoDatePart(value: string | null | undefined): string {
  const p = parse(value);
  return p ? `${String(p.y).padStart(4, "0")}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}` : "";
}

/** `iso` plus `days` whole days as YYYY-MM-DD (rolls over months and years); null when `iso` is not a date. */
export function addDaysIso(iso: string | null | undefined, days: number): string | null {
  const p = parse(iso);
  if (!p) return null;
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return `${String(t.getUTCFullYear()).padStart(4, "0")}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/** "Mon 21 Dec 2026" (or "Mon 21 Dec" without the year); "" when `iso` is not a date. */
export function formatLongDate(iso: string | null | undefined, withYear = true): string {
  const p = parse(iso);
  if (!p) return "";
  const weekday = WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
  return `${weekday} ${p.d} ${MONTHS[p.m - 1]}${withYear ? ` ${p.y}` : ""}`;
}

/** "{date}, from {time}" or just the date when there is no time; "" when there is no date. */
export function dateWithTime(iso: string | null | undefined, time: string | null | undefined, joiner: string, withYear = true): string {
  const date = formatLongDate(iso, withYear);
  if (!date) return "";
  return time ? `${date}${joiner}${time}` : date;
}
