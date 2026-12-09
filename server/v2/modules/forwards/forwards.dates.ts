import { ukDateString } from "../../utils/london-dates";
import { FORWARD_LEAD_DAYS, FORWARD_MONTHS } from "./forwards.types";

/**
 * Pure calendar-date maths on YYYY-MM-DD / YYYY-MM strings. Dates are computed in UTC
 * purely as calendar arithmetic, so they never shift with a time zone or a DST change.
 */

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

const pad = (n: number): string => String(n).padStart(2, "0");

export function monthKey(year: number, month: number): string {
  const index = year * 12 + (month - 1);
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function parseMonthKey(key: string): { year: number; month: number } | null {
  const m = MONTH_KEY.exec(key);
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
}

export function addMonths(key: string, n: number): string {
  const p = parseMonthKey(key);
  if (!p) throw new Error(`Invalid month ${key}`);
  return monthKey(p.year, p.month + n);
}

export function firstDay(key: string): string {
  return `${key}-01`;
}

export function lastDay(key: string): string {
  const p = parseMonthKey(key);
  if (!p) throw new Error(`Invalid month ${key}`);
  return `${key}-${pad(new Date(Date.UTC(p.year, p.month, 0)).getUTCDate())}`;
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Commission payment date of a booking: travel date minus 56 days, for every operator. */
export function paymentDate(travelDate: string): string {
  return addDaysYmd(travelDate, -FORWARD_LEAD_DAYS);
}

/** Month (YYYY-MM) in which a booking's commission is paid. */
export function paymentMonth(travelDate: string): string {
  return paymentDate(travelDate).slice(0, 7);
}

/** Travel dates that pay in the given month: first day + 56 .. last day + 56. */
export function travelWindow(key: string): { travelFrom: string; travelTo: string } {
  return {
    travelFrom: addDaysYmd(firstDay(key), FORWARD_LEAD_DAYS),
    travelTo: addDaysYmd(lastDay(key), FORWARD_LEAD_DAYS),
  };
}

/** London today as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return ukDateString(now);
}

/** 12 London calendar months starting with the current one. */
export function rollingMonths(now: Date = new Date()): string[] {
  const first = londonToday(now).slice(0, 7);
  return Array.from({ length: FORWARD_MONTHS }, (_, i) => addMonths(first, i));
}

/** The same months a year earlier, in the same order. */
export function lastYearMonths(now: Date = new Date()): string[] {
  return rollingMonths(now).map((m) => addMonths(m, -12));
}

export function isInRollingWindow(key: string, now: Date = new Date()): boolean {
  return rollingMonths(now).includes(key);
}

export function isInRollingOrLastYear(key: string, now: Date = new Date()): boolean {
  return isInRollingWindow(key, now) || lastYearMonths(now).includes(key);
}
