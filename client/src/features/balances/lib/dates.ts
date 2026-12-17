import { addDaysToKey } from "@/lib/london-day";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function utcOf(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(key: string, days: number): string {
  return addDaysToKey(key.slice(0, 10), days);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to).getTime() - utcOf(from).getTime()) / 86_400_000);
}

/** "Sat 17 Oct"; the year is added when asked for or when it isn't the current year (`todayKey`'s). */
export function formatDay(key: string, todayKey: string, withYear = false): string {
  const d = utcOf(key);
  const year = d.getUTCFullYear();
  const showYear = withYear || year !== utcOf(todayKey).getUTCFullYear();
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}${showYear ? ` ${year}` : ""}`;
}

/** "17 Oct": the day and month only. */
export function formatDayMonth(key: string): string {
  const d = utcOf(key);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** "Tue 15 Dec 2026". */
export function formatLongDay(key: string): string {
  return formatDay(key, key, true);
}

/** "December" from a day key. */
export function monthName(key: string): string {
  return LONG_MON[utcOf(key).getUTCMonth()] ?? "";
}

const LONDON_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "28 Nov at 09:40" in UK time, from an ISO timestamp; "" when it can't be read. */
export function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts: Record<string, string> = {};
  for (const p of LONDON_PARTS.formatToParts(date)) parts[p.type] = p.value;
  return `${Number(parts.day)} ${MON[Number(parts.month) - 1] ?? ""} at ${parts.hour}:${parts.minute}`;
}

/** "28 Nov" in UK time, from an ISO timestamp. */
export function formatStampDay(iso: string): string {
  const stamp = formatStamp(iso);
  return stamp.split(" at ")[0] ?? "";
}
