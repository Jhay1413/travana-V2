import { toUkWallClock, ukLocalToUtc } from "../../utils/uk-time";
import { ukAddDays, ukDateString, ukMonthEnd, ukStartOfDay, ukStartOfMonth, ukStartOfWeek } from "../../utils/london-dates";
import { countWorkingDays } from "../../utils/leave-days";

export interface CompareDateRange {
  from: Date;
  to: Date;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function londonMidnight(year: number, month: number, day: number): Date {
  return ukLocalToUtc({ year, month, day, hour: 0, minute: 0, second: 0 });
}

export interface HeadlineWindows {
  today: CompareDateRange;
  todayPrev: CompareDateRange;
  week: CompareDateRange;
  weekPrev: CompareDateRange;
  month: CompareDateRange;
  monthPrev: CompareDateRange;
  /** The whole previous calendar month (for the avg-per-booking comparison). */
  prevFullMonth: CompareDateRange;
}

/**
 * Whole-London-day windows, half-open [from, to). "Previous" windows are the same
 * weekday a week earlier, last week Monday..same weekday, and the previous month
 * from the 1st up to the same day-of-month (clamped to that month's length).
 */
export function headlineWindows(now: Date = new Date()): HeadlineWindows {
  const w = toUkWallClock(now);
  const todayStart = ukStartOfDay(now);
  const tomorrow = ukAddDays(todayStart, 1);
  const weekStart = ukStartOfWeek(now);
  const monthStart = ukStartOfMonth(now);
  const prev = w.month === 1 ? { year: w.year - 1, month: 12 } : { year: w.year, month: w.month - 1 };
  const prevStart = londonMidnight(prev.year, prev.month, 1);
  const cutDay = Math.min(w.day, daysInMonth(prev.year, prev.month));
  return {
    today: { from: todayStart, to: tomorrow },
    todayPrev: { from: ukAddDays(todayStart, -7), to: ukAddDays(tomorrow, -7) },
    week: { from: weekStart, to: tomorrow },
    weekPrev: { from: ukAddDays(weekStart, -7), to: ukAddDays(tomorrow, -7) },
    month: { from: monthStart, to: ukMonthEnd(now) },
    monthPrev: { from: prevStart, to: londonMidnight(prev.year, prev.month, cutDay + 1) },
    prevFullMonth: { from: prevStart, to: monthStart },
  };
}

/** Monday-Saturday London dates (Sundays off) from today (inclusive) to the last day of the month. No bank holidays. */
export function workingDaysLeftInMonth(now: Date = new Date()): number {
  const w = toUkWallClock(now);
  const last = `${w.year}-${String(w.month).padStart(2, "0")}-${String(daysInMonth(w.year, w.month)).padStart(2, "0")}`;
  return countWorkingDays(ukDateString(now), last, "mon-sat");
}

export interface TrendMonth {
  /** London month key, YYYY-MM. */
  key: string;
  year: number;
  month: number;
}

/** The last `months` calendar months ending with the current London month, oldest first. */
export function trendMonths(months: number, now: Date = new Date()): TrendMonth[] {
  const w = toUkWallClock(now);
  const out: TrendMonth[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const index = w.year * 12 + (w.month - 1) - i;
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    out.push({ key: `${year}-${String(month).padStart(2, "0")}`, year, month });
  }
  return out;
}

/** Window covering the trend: the first month's 1st to the end of the current month. */
export function trendRange(months: number, now: Date = new Date()): CompareDateRange {
  const first = trendMonths(months, now)[0];
  return { from: londonMidnight(first.year, first.month, 1), to: ukMonthEnd(now) };
}
