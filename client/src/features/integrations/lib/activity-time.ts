const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DATE_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });

/** "Thu 10 Dec", in UK time. Empty for an unreadable time. */
export function formatUkDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : DAY.format(d).replace(/,/g, "");
}

/** "16:12" for something that happened today (UK), else "Thu 10 Dec". */
export function formatActivityTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return DATE_KEY.format(d) === DATE_KEY.format(now) ? TIME.format(d) : DAY.format(d).replace(/,/g, "");
}
