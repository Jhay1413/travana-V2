import { toUkWallClock, ukLocalToUtc } from "../../../utils/uk-time";
import { isUkBankHoliday } from "./bank-holidays";

/**
 * Is a shop open or closed at an instant, from its saved opening hours. Pure: the clock is always passed in.
 *
 * branches.opening_hours is a list of { day: "Mon", open: true, openTime: "08:00", closeTime: "17:00" }, one per
 * weekday. All times are UK wall-clock times, so the maths follows the clocks changing (an 08:00 opening is 07:00 UTC
 * in summer and 08:00 UTC in winter). A day is closed when it is switched off, missing, or its times are not valid
 * (close must be after open; "00:00" as a closing time means midnight at the end of the day). Bank holidays are closed
 * unless the branch says it opens on them.
 */

export interface BranchSchedule {
  /** branches.opening_hours (jsonb): anything may be stored there, so it is checked here. */
  openingHours: unknown;
  bankHolidaysOpen: boolean;
}

export interface OpenInterval {
  start: Date;
  end: Date;
}

interface DayWindow {
  openMin: number;
  closeMin: number;
}

const DAY_INDEX: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const TIME_RE = /^(\d{1,2}):(\d{2})$/;
/** How far back a closed period's start is searched. A real closure (bank holiday weekend) is a few days. */
const LOOKBACK_DAYS = 14;

function toMinutes(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const m = TIME_RE.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

/** One window per weekday (Monday = 0), or null where the shop is closed all day. */
export function parseWeek(raw: unknown): Array<DayWindow | null> {
  const week: Array<DayWindow | null> = [null, null, null, null, null, null, null];
  if (!Array.isArray(raw)) return week;
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as { day?: unknown; open?: unknown; openTime?: unknown; closeTime?: unknown };
    if (e.open !== true || typeof e.day !== "string") continue;
    const index = DAY_INDEX[e.day.trim().slice(0, 3).toLowerCase()];
    if (index === undefined) continue;
    const openMin = toMinutes(e.openTime);
    let closeMin = toMinutes(e.closeTime);
    if (openMin === null || closeMin === null) continue;
    if (closeMin === 0 && openMin > 0) closeMin = 24 * 60;
    if (closeMin <= openMin) continue;
    week[index] = { openMin, closeMin };
  }
  return week;
}

/** True when at least one weekday has valid opening times: the only case where "closed now" means anything. */
export function hasOpeningHours(raw: unknown): boolean {
  return parseWeek(raw).some((d) => d !== null);
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** Calendar arithmetic on a "YYYY-MM-DD" date (UTC, so immune to clock changes). */
function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const t = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function ukIsoDate(instant: Date): string {
  const w = toUkWallClock(instant);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

/** Monday = 0 ... Sunday = 6 for a calendar date. */
function weekdayIndex(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return (new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay() + 6) % 7;
}

/** The UK wall-clock minute-of-day on a calendar date as an instant (1440 = midnight at the end of that date). */
function atMinute(isoDate: string, minutes: number): Date {
  const date = minutes >= 24 * 60 ? addDays(isoDate, 1) : isoDate;
  const minuteOfDay = minutes >= 24 * 60 ? 0 : minutes;
  const [y, m, d] = date.split("-").map(Number);
  return ukLocalToUtc({ year: y ?? 0, month: m ?? 1, day: d ?? 1, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60, second: 0 });
}

/** The interval the shop is open on one UK calendar date, or null when it is closed all day. */
export function openIntervalOn(schedule: BranchSchedule, isoDate: string, week: Array<DayWindow | null> = parseWeek(schedule.openingHours)): OpenInterval | null {
  if (!schedule.bankHolidaysOpen && isUkBankHoliday(isoDate)) return null;
  const window = week[weekdayIndex(isoDate)];
  if (!window) return null;
  return { start: atMinute(isoDate, window.openMin), end: atMinute(isoDate, window.closeMin) };
}

/** Open at this instant? A shop with no valid opening hours is never reported open (callers check hasOpeningHours first). */
export function isOpenAt(schedule: BranchSchedule, instant: Date): boolean {
  const interval = openIntervalOn(schedule, ukIsoDate(instant));
  return interval !== null && interval.start.getTime() <= instant.getTime() && instant.getTime() < interval.end.getTime();
}

/**
 * When the closed period that `now` is in began: the end of the most recent opening interval. Null when the shop is
 * open now, has no opening hours, or was not open at any time in the last 14 days (the start cannot be told).
 */
export function closedPeriodStart(schedule: BranchSchedule, now: Date): Date | null {
  const week = parseWeek(schedule.openingHours);
  if (!week.some((d) => d !== null)) return null;
  if (isOpenAt(schedule, now)) return null;
  const today = ukIsoDate(now);
  for (let back = 0; back <= LOOKBACK_DAYS; back += 1) {
    const interval = openIntervalOn(schedule, addDays(today, -back), week);
    if (interval && interval.end.getTime() <= now.getTime()) return interval.end;
  }
  return null;
}
