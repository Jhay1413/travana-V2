import type { HeadlineComparison, HeadlineResponse } from "../types";
import { londonWeekday } from "./dashboard-date";
import { gbp, gbp2, plural } from "./money";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_WEEKDAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short" });
const LONDON_MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric" });

export interface Trend {
  direction: "up" | "down";
  /** "▲ £150 on last Thursday" */
  text: string;
}

export interface ProfitTile {
  key: "today" | "week" | "month" | "avg";
  label: string;
  value: string;
  sub: string;
  trend: Trend | null;
}

/** "Thu" in London. */
export function londonShortWeekday(d: Date): string {
  return SHORT_WEEKDAY.format(d);
}

/** The month before the current London month, "November". */
export function previousMonthName(now: Date): string {
  const month = Number(LONDON_MONTH.format(now)); // 1-12
  return MONTHS[(month + 10) % 12] ?? "";
}

/** The current London month, "December". */
export function currentMonthName(now: Date): string {
  return MONTHS[Number(LONDON_MONTH.format(now)) - 1] ?? "";
}

function arrow(direction: "up" | "down"): string {
  return direction === "up" ? "▲" : "▼";
}

/** Whole-pound difference vs the previous figure; null when there is nothing to compare or it rounds to nothing. */
function poundTrend(current: number, previous: number | null, suffix: (dir: "up" | "down") => string): Trend | null {
  if (previous === null) return null;
  const diff = current - previous;
  if (Math.round(Math.abs(diff)) === 0) return null;
  const direction = diff > 0 ? "up" : "down";
  return { direction, text: `${arrow(direction)} ${gbp(Math.abs(diff))} ${suffix(direction)}` };
}

/** "▲ 9% on last week"; null with no previous, a zero previous (no base to compare) or a 0% change. */
export function weekTrend(current: number, previous: number | null): Trend | null {
  if (previous === null || previous === 0) return null;
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (pct === 0) return null;
  const direction = pct > 0 ? "up" : "down";
  return { direction, text: `${arrow(direction)} ${Math.abs(pct)}% on last week` };
}

function avgTrend(current: number, previous: number | null, monthName: string): Trend | null {
  if (previous === null) return null;
  const diff = current - previous;
  if (Math.round(Math.abs(diff) * 100) === 0) return null;
  const direction = diff > 0 ? "up" : "down";
  return { direction, text: `${arrow(direction)} ${gbp2(Math.abs(diff))} on ${monthName}` };
}

function bookingsSub(h: HeadlineComparison): string {
  return plural(h.bookings, "booking");
}

/** The four tiles under the target card. */
export function buildProfitTiles(h: HeadlineResponse, now: Date): ProfitTile[] {
  const weekday = londonWeekday(now);
  const prevMonth = previousMonthName(now);
  return [
    {
      key: "today",
      label: "Today's profit",
      value: gbp(h.today.profit),
      sub: `From ${bookingsSub(h.today)} today`,
      trend: poundTrend(h.today.profit, h.today.previousProfit, () => `on last ${weekday}`),
    },
    {
      key: "week",
      label: "This week's profit",
      value: gbp(h.week.profit),
      sub: `From ${bookingsSub(h.week)}, Mon to ${londonShortWeekday(now)}`,
      trend: weekTrend(h.week.profit, h.week.previousProfit),
    },
    {
      key: "month",
      label: "This month's profit",
      value: gbp(h.month.profit),
      sub: `${bookingsSub(h.month)} so far`,
      trend: poundTrend(h.month.profit, h.month.previousProfit, (dir) => `${dir === "up" ? "ahead of" : "behind"} this point in ${prevMonth}`),
    },
    {
      key: "avg",
      label: "Average profit per booking",
      value: gbp2(h.avgPerBooking.value),
      sub: "This month, per booking made",
      trend: avgTrend(h.avgPerBooking.value, h.avgPerBooking.previous, prevMonth),
    },
  ];
}
