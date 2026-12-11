import type { ScheduledPurpose } from "../../customer-messaging/customer-messaging.types";

// The three Messages-page messages sent by the daily scheduled sweep: quote follow-up, welcome home, birthday wishes.

export type ScheduledKey = ScheduledPurpose;
export const SCHEDULED_KEYS: readonly ScheduledKey[] = ["quote_follow_up", "welcome_home", "birthday"];

/** Days boxes (coordinator defaults per the plan Addendum). Birthday has no days. */
export const SCHEDULED_DAYS = {
  quote_follow_up: { min: 1, max: 30, default: 2 },
  welcome_home: { min: 0, max: 14, default: 1 },
} as const;

export type LedgerSubject = "quote" | "booking" | "client";

/** What every selector returns about the person. Selectors already exclude the people who must not be messaged. */
interface CandidateBase {
  orgId: string;
  clientId: string;
  firstName: string;
  surename: string;
  /** client_table.status; anything but "active" (a merged client) is never messaged. */
  clientStatus: string;
}

export interface QuoteCandidate extends CandidateBase {
  kind: "quote";
  quoteId: string;
  transactionId: string;
  destination: string | null;
  travelDate: string;
  token: string | null;
  sentAt: Date;
  linkValidUntil: Date | null;
  ownerUserId: string;
  ownerBranchId: string | null;
}

export interface BookingCandidate extends CandidateBase {
  kind: "booking";
  bookingId: string;
  transactionId: string;
  destination: string | null;
  travelDate: string;
  nights: number;
  haysRef: string;
  supplierRef: string;
  ownerUserId: string;
  ownerBranchId: string | null;
}

export interface BirthdayCandidate extends CandidateBase {
  kind: "client";
  /** YYYY-MM-DD */
  dob: string;
}

export type ScheduledCandidate = QuoteCandidate | BookingCandidate | BirthdayCandidate;

export interface DayRangeQuery {
  orgId: string;
  /** Inclusive UK calendar days (YYYY-MM-DD) of the anchor (quote sent day, or return day). */
  fromDay: string;
  toDay: string;
  limit?: number;
  /** "Now": quotes whose link already stopped opening are left out. */
  now: Date;
}

export interface BirthdayQuery {
  orgId: string;
  /** UK days to look at (YYYY-MM-DD); the sweep passes just today. */
  days: string[];
  /** Ledger year (period_key) the people must not already have been wished for. */
  periodKey: string;
  limit?: number;
}

export interface ScheduledSweepSummary {
  /** False when another server instance held the lock. */
  lockAcquired: boolean;
  rulesChecked: number;
  /** Rules skipped because the message is not ready (no approved template, not connected, mapping...). */
  rulesBlocked: number;
  candidates: number;
  sent: number;
  skipped: number;
  failed: number;
}

export const emptySummary = (): ScheduledSweepSummary => ({
  lockAcquired: true,
  rulesChecked: 0,
  rulesBlocked: 0,
  candidates: 0,
  sent: 0,
  skipped: 0,
  failed: 0,
});
