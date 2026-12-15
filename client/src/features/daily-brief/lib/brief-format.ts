import type { BriefCount, BriefCountKey, BriefDay, BriefMissing, BriefPaymentRow, BriefTarget } from "../types";
import { gbp, plural } from "@/lib/money";

const LONDON = "Europe/London";

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: LONDON, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "14:05" in London. */
export function londonClock(d: Date): string {
  return CLOCK.format(d);
}

function utcNoon(ymd: string): Date {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

function parts(ymd: string, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }).formatToParts(utcNoon(ymd))) {
    if (x.type !== "literal") p[x.type] = x.value;
  }
  return p;
}

/** "Monday". */
export function weekdayName(ymd: string): string {
  return parts(ymd, { weekday: "long" }).weekday ?? "";
}

/** "Monday 14 December". */
export function longDayName(ymd: string): string {
  const p = parts(ymd, { weekday: "long", day: "numeric", month: "long" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Thu 17 Dec". */
export function shortDayName(ymd: string): string {
  const p = parts(ymd, { weekday: "short", day: "numeric", month: "short" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "MON 14 DEC" for the departures day headers. */
export function groupDayLabel(ymd: string, isToday: boolean): string {
  const p = parts(ymd, { weekday: "short", day: "numeric", month: "short" });
  const base = `${p.weekday} ${p.day} ${p.month}`.toUpperCase();
  return isToday ? `${base} · TODAY` : base;
}

/** "December" from a YYYY-MM key. */
export function monthName(monthKey: string): string {
  return parts(`${monthKey}-01`, { month: "long" }).month ?? "";
}

export function heroTitle(day: BriefDay, date: string, scopeName: string | null): string {
  const base = day === "today" ? longDayName(date) : `Yesterday, ${longDayName(date)}`;
  return scopeName ? `${base} · ${scopeName}` : base;
}

export function heroSub(day: BriefDay): string {
  return day === "today"
    ? "Everything happening in the business right now. Figures update as the team works."
    : "How yesterday finished. Use it to open the morning meeting.";
}

export function dayProfitLabel(day: BriefDay): string {
  return day === "today" ? "Today's profit" : "Yesterday's profit";
}

export function dayProfitSub(day: BriefDay, bookings: number): string {
  if (bookings <= 0) return day === "today" ? "No bookings yet" : "No bookings";
  return day === "today" ? `From ${plural(bookings, "booking")} so far` : `From ${plural(bookings, "booking")}`;
}

export interface Trend {
  text: string;
  tone: "good" | "bad" | "flat";
}

/** The agency profit line under the day's profit, against the same weekday last week. */
export function profitTrend(profit: number, lastWeek: number, weekday: string): Trend {
  const diff = Math.round(profit - lastWeek);
  if (diff > 0) return { text: `▲ ${gbp(diff)} on last ${weekday}`, tone: "good" };
  if (diff < 0) return { text: `▼ ${gbp(-diff)} on last ${weekday}`, tone: "bad" };
  return { text: `Same as last ${weekday}`, tone: "flat" };
}

export function targetPercentText(t: BriefTarget): string {
  return t.percent === null ? "No target set" : `${Math.round(t.percent)}%`;
}

export function targetSub(t: BriefTarget): string {
  if (t.target === null) return "Set a month target on the Targets page";
  if (t.toGo <= 0) return `Target of ${gbp(t.target)} reached`;
  const perDay = t.perDay === null ? "" : ` · ${gbp(t.perDay)} a day`;
  return `${gbp(t.toGo)} to go of ${gbp(t.target)}${perDay}`;
}

export const COUNT_LABELS: Record<BriefCountKey, string> = {
  enquiries: "New enquiries",
  quotes: "Quotes sent",
  bookings: "Bookings",
  lost: "Lost deals",
};

/** "▲ 2 more than last Monday (so far)". Lost deals are good when lower. */
export function countTrend(c: BriefCount, weekday: string, day: BriefDay): Trend | null {
  if (c.lastWeek === null) return null;
  const diff = c.value - c.lastWeek;
  const suffix = day === "today" ? " (so far)" : "";
  if (diff === 0) return { text: `Same as last ${weekday}${suffix}`, tone: "flat" };
  const more = diff > 0;
  const good = c.key === "lost" ? !more : more;
  return { text: `${more ? "▲" : "▼"} ${Math.abs(diff)} ${more ? "more" : "fewer"} than last ${weekday}${suffix}`, tone: good ? "good" : "bad" };
}

export function scopedCountLine(c: BriefCount): string {
  return `${c.value} of ${c.agencyTotal} across the agency`;
}

export function paymentDueLabel(row: BriefPaymentRow, todayYmd: string): string {
  if (row.daysOverdue > 0) return `${row.daysOverdue} ${row.daysOverdue === 1 ? "day" : "days"} overdue`;
  if (row.dueDate === todayYmd) return "Due today";
  return `Due ${shortDayName(row.dueDate)}`;
}

export function paymentsSub(overdue: number, dueByWeekEnd: number, weekEnd: string): string {
  return `${overdue} overdue · ${dueByWeekEnd} due by ${shortDayName(weekEnd)}`;
}

export const MISSING_LABELS: Record<BriefMissing, string> = {
  passports: "Passports missing",
  tickets: "Tickets missing",
  balance: "Balance due",
};

export function meetingProgress(points: Array<{ ticked: boolean }>): string {
  return `${points.filter((p) => p.ticked).length} of ${points.length} covered`;
}

export function feedClock(iso: string): string {
  return londonClock(new Date(iso));
}
