import type { IsellCheckSnapshot, IsellDispatchStatus, IsellRequestReason } from "@shared/schema";
import type { IsellBalanceStatus, IsellEmailSource, IsellFieldError } from "@shared/isell-check/isell-check.contract";

/**
 * One validated push, as the service works with it. Money is whole pence. Passenger names, dates of birth, the lead's
 * email address and the account holder are checked by the validator and then DROPPED: only counts and "an email
 * exists" survive here.
 *
 * scope "overview" = only the iSell Overview tab was read: the full-only fields (marked below) are then null.
 */
export interface IsellCheckInput {
  scope: "full" | "overview";
  haysRef: string;
  checkedAt: Date;
  currency: string;
  /** Full-only fields are null on an overview check (grossTotalPence only when the Overview tab shows a total). */
  grossPackagePence: number | null;
  grossTotalPence: number | null;
  serviceChargePence: number | null;
  promoDiscountPence: number | null;
  depositPaidPence: number;
  depositMethod: string | null;
  depositDate: string | null;
  costingsDepositPence: number | null;
  balanceDuePence: number;
  paymentDueDate: string;
  departureDate: string;
  adults: number | null;
  children: number | null;
  infants: number | null;
  totalPassengers: number | null;
  passengerListCount: number | null;
  leadCount: number | null;
  emailPresent: boolean | null;
  emailSource: IsellEmailSource | null;
  grokFlags: string[];
  snapshot: IsellCheckSnapshot | null;
}

export type ParsedIsellCheck =
  | { ok: true; data: IsellCheckInput }
  | { ok: false; ref: string | null; errors: IsellFieldError[] };

/** A live booking of the agency that carries a HAY ref. */
export interface BookingMatch {
  bookingId: string;
  haysRef: string;
  /** adults + children + infants on our booking. */
  partySize: number;
}

/** An open (not fulfilled, not expired) request to check a booking. */
export interface OpenRequest {
  id: string;
  bookingId: string;
  haysRef: string;
  reason: IsellRequestReason;
  targetDate: string;
  firstRequestedOn: string;
}

export type BatchItemStatus = "created" | "updated" | "stale" | "unmatched" | "ambiguous" | "invalid";

export interface SubmitResult {
  status: "created" | "updated";
  checkId: string;
  bookingId: string;
  serverFlags: string[];
}

/** A live, upcoming booking of an active agency that may be due a check today (SQL pre-filter output). */
export interface CheckCandidate {
  orgId: string | null;
  bookingId: string;
  haysRef: string;
  /** London date the booking was made; null when the row has no creation date. */
  createdOn: string | null;
  /** The due date in force: a moved date, else travel date minus the operator's balance-due weeks. */
  effectiveDue: string | null;
}

/** An open request that Travana should ask Grok about today. */
export interface DispatchableRequest {
  id: string;
  orgId: string;
  haysRef: string;
  reason: IsellRequestReason;
  targetDate: string;
}

/** An open request of a platform-mode agency as the platform bot's job list reads it. No customer data. */
export interface PlatformJob {
  /** The request id: the bot's job id. */
  id: string;
  orgId: string;
  orgName: string;
  vaultLabel: string;
  dailyCap: number;
  haysRef: string;
  reason: IsellRequestReason;
  targetDate: string;
  /** London day Travana first asked (the age of the request: older waits first). */
  firstRequestedOn: string;
}

/** A request looked up by its job id (any state), to decide whether a submission may be stored against it. */
export interface PlatformJobRecord {
  id: string;
  orgId: string;
  bookingId: string;
  haysRef: string;
  fulfilledAt: Date | null;
  expiredAt: Date | null;
}

export type DispatchStatus = IsellDispatchStatus;

export interface BatchItemResult {
  isell_reference: string | null;
  status: BatchItemStatus;
  errors?: IsellFieldError[];
  flags?: string[];
}

/** What the reader worker's claim query needs. */
export interface ClaimReaderOptions {
  now: Date;
  todayYmd: string;
  claimedBy: string;
  perOrgMax: number;
  totalMax: number;
  maxAttempts: number;
  /** A claim older than this is treated as abandoned (a crashed server) and can be taken again. */
  staleClaimMs: number;
}

/** An open request claimed by the reader worker. No customer data. */
export interface ClaimedReaderJob {
  id: string;
  orgId: string;
  bookingId: string;
  haysRef: string;
  attempts: number;
  reason: IsellRequestReason;
  /** iSell's own booking id when already learnt (a shortcut, re-verified on every read). */
  isellBookingId: string | null;
}
