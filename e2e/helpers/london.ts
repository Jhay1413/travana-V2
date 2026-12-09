/**
 * Date helpers for the e2e expectations. The expectations reuse the app's own London date helpers, so a wrong helper would
 * make the app and its test agree on a wrong answer. To stop that, london.test.ts (vitest, run by npm test) checks the helpers against
 * answers worked out by hand (no helper in the expectation).
 */
import { addMonths, format, parse } from "date-fns";
import { londonDateTimeToIso } from "../../client/src/features/tickets/lib/london-datetime";

/** The instant at which the clock in London shows this date and time (DST-safe; do not use 00:00 or 01:00). */
export function londonAt(dateKey: string, hhmm: string): Date {
  const iso = londonDateTimeToIso(dateKey, hhmm);
  if (!iso) throw new Error(`Not a London date and time: ${dateKey} ${hhmm}`);
  return new Date(iso);
}

/** YYYY-MM-DD plus whole calendar months, clamped to the month end, the way the app (date-fns addMonths) does it. */
export function plusMonths(ymd: string, months: number): string {
  return format(addMonths(parse(ymd, "yyyy-MM-dd", new Date()), months), "yyyy-MM-dd");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Fri 4 Sep 2026" for a YYYY-MM-DD, written from fixed names (Intl spells September "Sept" in some versions). */
export function shortLongDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]} ${y}`;
}
