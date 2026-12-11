import { ukLocalToUtc } from "../../../utils/uk-time";
import { addDaysToIsoDate, startOfUkDay, ukDateString } from "../../sms/sms.schedule";
import { AUTO_MESSAGE_SWEEP_HOUR_UK } from "./scheduled-messages.schedule";

// UK-day maths for the three selectors. Everything is calendar arithmetic on YYYY-MM-DD strings, so a clock-change
// day (23 or 25 hours long) never shifts a match by a day.

export { addDaysToIsoDate, ukDateString };

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** The instants a UK calendar day starts and (exclusively) ends. Correct on 23 and 25 hour days. */
export function ukDayBounds(isoDay: string): { start: Date; end: Date } {
  // Noon UTC is the same UK calendar date in both GMT and BST.
  const start = startOfUkDay(new Date(`${isoDay}T12:00:00Z`));
  const end = startOfUkDay(new Date(`${addDaysToIsoDate(isoDay, 1)}T12:00:00Z`));
  return { start, end };
}

/** Quote follow-up: the UK day a quote must have been sent on for today to be its follow-up day. */
export function quoteSentDayFor(today: string, daysAfter: number): string {
  return addDaysToIsoDate(today, -daysAfter);
}

/** Welcome home: the return day (travel date + nights) a booking must have for today to be its welcome-home day. */
export function returnDayFor(today: string, daysAfter: number): string {
  return addDaysToIsoDate(today, -daysAfter);
}

/** travel date + nights, as YYYY-MM-DD. */
export function returnDay(travelDate: string, nights: number): string {
  return addDaysToIsoDate(travelDate, nights);
}

/**
 * The MM-DD dates of birth that are celebrated on a UK day. A 29 February birthday is celebrated on 28 February in
 * a year that has no 29 February.
 */
export function birthdayMonthDaysFor(isoDay: string): string[] {
  const monthDay = isoDay.slice(5);
  const year = Number(isoDay.slice(0, 4));
  return monthDay === "02-28" && !isLeapYear(year) ? ["02-28", "02-29"] : [monthDay];
}

/** Is this date of birth (YYYY-MM-DD) celebrated on this UK day? */
export function isBirthdayOn(dob: string, isoDay: string): boolean {
  return birthdayMonthDaysFor(isoDay).includes(dob.slice(5, 10));
}

/** 09:00 UK on a UK day: when the sweep sends that day's messages. */
export function sweepInstantOn(isoDay: string): Date {
  const [year, month, day] = isoDay.split("-").map(Number);
  return ukLocalToUtc({ year: year ?? 0, month: month ?? 1, day: day ?? 1, hour: AUTO_MESSAGE_SWEEP_HOUR_UK, minute: 0, second: 0 });
}

/** "21 December 2026" in UK time, for the quote_valid_until detail. */
export function formatUkLongDate(instant: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" }).format(instant);
}

/** "21 December 2026" for a YYYY-MM-DD date. */
export function formatIsoLongDate(isoDay: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${isoDay}T12:00:00Z`));
}

/** The 8 UK days from `today` to `today + 7`, for the "Coming up" window. */
export function nextDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDaysToIsoDate(today, i));
}
