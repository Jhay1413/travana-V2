import { ukDateString } from "../../utils/london-dates";
import type { IsellRequestReason } from "@shared/schema";

/**
 * Pure scheduling decisions for the daily iSell check dispatch. No I/O, so every date rule here is unit tested without a
 * clock, a database or cron. All dates are Europe/London calendar days written YYYY-MM-DD.
 */

export const ISELL_CHECK_ENV_VAR = "ISELL_CHECK_CRON_ENABLED";
/** Daily at 07:00 in ISELL_CHECK_TIMEZONE (so it follows UK summer/winter time). */
export const ISELL_CHECK_CRON = "0 7 * * *";
export const ISELL_CHECK_TIMEZONE = "Europe/London";

/** Days after the booking date a first check is due. */
export const AFTER_BOOKING_DAYS = 2;
/** A booking missed by the job (server down) is still picked up for this many days after it became due. */
export const CATCH_UP_DAYS = 7;
/** A check is due this many days before the balance due date (4 weeks). */
export const PRE_BALANCE_DAYS = 28;
/** Travana asks once a day, this many times, then gives up ("no reply"). */
export const MAX_ATTEMPTS = 3;

/** Real triggers go to an agency's Grok routine, so only the exact string "true" turns the job on. */
export function isIsellCheckCronEnabled(env: Record<string, string | undefined>): boolean {
  return env[ISELL_CHECK_ENV_VAR] === "true";
}

/** The London calendar day of an instant. */
export function londonToday(now: Date): string {
  return ukDateString(now);
}

/** Calendar-day arithmetic on a YYYY-MM-DD string (no timezone involved, so no DST surprises). */
export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface DueRequest {
  reason: IsellRequestReason;
  /** The date the check is for: the booking date (after_booking) or the effective due date (pre_balance). */
  targetDate: string;
}

/**
 * First check: London date of the booking + 2 days has arrived, and not more than CATCH_UP_DAYS ago.
 * `createdOn` is the London date the booking was made.
 */
export function afterBookingDue(createdOn: string, today: string): DueRequest | null {
  const dueFrom = addDaysYmd(createdOn, AFTER_BOOKING_DAYS);
  const dueUntil = addDaysYmd(dueFrom, CATCH_UP_DAYS);
  if (today < dueFrom || today > dueUntil) return null;
  return { reason: "after_booking", targetDate: createdOn };
}

/**
 * Check before the balance falls due: from 28 days ahead of the effective due date until the day before it. A due date that
 * has been moved is a different target date, so it makes a new request.
 */
export function preBalanceDue(effectiveDue: string, today: string): DueRequest | null {
  const from = addDaysYmd(effectiveDue, -PRE_BALANCE_DAYS);
  if (today < from || today >= effectiveDue) return null;
  return { reason: "pre_balance", targetDate: effectiveDue };
}

/** The oldest booking date the after-booking window can still reach today (used to narrow the selection SQL). */
export function afterBookingWindowStart(today: string): string {
  return addDaysYmd(today, -(AFTER_BOOKING_DAYS + CATCH_UP_DAYS));
}

/** The newest booking date that is already due today. */
export function afterBookingWindowEnd(today: string): string {
  return addDaysYmd(today, -AFTER_BOOKING_DAYS);
}

/** Requests due for one live booking today (after-booking and/or pre-balance). */
export function dueRequestsFor(createdOn: string | null, effectiveDue: string | null, today: string): DueRequest[] {
  const out: DueRequest[] = [];
  const first = createdOn ? afterBookingDue(createdOn, today) : null;
  if (first) out.push(first);
  if (effectiveDue) {
    const pre = preBalanceDue(effectiveDue, today);
    if (pre) out.push(pre);
  }
  return out;
}

/** True when the request was already asked about today (London), so the daily run must not ask twice. */
export function dispatchedToday(lastDispatchedAt: Date | null, today: string): boolean {
  return lastDispatchedAt !== null && ukDateString(lastDispatchedAt) === today;
}
