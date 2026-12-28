// iSell booking check: the contract shared by the server and (later) the booking panel.
// Money is whole pence in every view; the database keeps numeric(10,2).

export const ISELL_LIMITS = {
  batchMax: 200,
  historyMonths: 24,
  /** Direct debit = the balance due date falls this many days (inclusive) before departure. */
  directDebitMinDays: 42,
  directDebitMaxDays: 56,
  /** A check dated further ahead than this is refused (it would block every later, honest check as "stale"). */
  futureToleranceMinutes: 15,
  /** What is kept of Grok's free-text flag list (the rest is cut). */
  maxFlags: 20,
  maxFlagLength: 200,
  /** "Check iSell now": the same booking cannot be requested again within this many minutes. */
  manualCooldownMinutes: 10,
  /** "Check unpaid in iSell": the most bookings one press may queue. */
  bulkMaxPerPress: 2000,
  /** The reader works this many bookings per agency per run, one run every 2 minutes (the basis of the time estimate). */
  readerBookingsPerRun: 50,
  readerRunMinutes: 2,
} as const;

export const ISELL_ERROR_CODES = {
  stale: "ISELL_CHECK_STALE",
  unmatched: "ISELL_BOOKING_NOT_FOUND",
  ambiguous: "ISELL_BOOKING_AMBIGUOUS",
  noCheck: "ISELL_NO_CHECK",
  invalid: "ISELL_INVALID",
  /** "Check iSell now": the booking cannot be checked (not live, or no canonical HAY reference). */
  notCheckable: "ISELL_NOT_CHECKABLE",
  /** The agency has no unrevoked iSell token and no enabled Grok routine. */
  notSetUp: "ISELL_NOT_SET_UP",
  recentlyRequested: "ISELL_RECENTLY_REQUESTED",
  /** "Check unpaid in iSell": more bookings than one press may queue. */
  tooManyToQueue: "ISELL_TOO_MANY_TO_QUEUE",
  /** Platform mode: the agency's iSell is not connected yet, or paused (see isell-settings.contract). */
  platformNotConnected: "ISELL_PLATFORM_NOT_CONNECTED",
  platformPaused: "ISELL_PLATFORM_PAUSED",
  planDisabled: "ISELL_PLAN_DISABLED",
  /** No iSell login passed Test login yet: the agency has to save one on Integrations before checks run. */
  loginNeeded: "ISELL_LOGIN_NEEDED",
  /** An agency's own Grok token used while Travana's platform bot (or nobody) reads its iSell. */
  managedByTravana: "ISELL_MANAGED_BY_TRAVANA",
  off: "ISELL_OFF",
} as const;

/** Flags the server raises itself (stored as codes; the label is what staff read). */
export const ISELL_SERVER_FLAG_LABELS = {
  totals_mismatch: "Deposit paid plus balance due does not equal the gross total price",
  costings_deposit_mismatch: "Costings deposit differs from the deposit paid on Receipts",
  due_after_departure: "Balance due date is after the departure date",
  passenger_count_mismatch: "Passenger numbers do not add up (adults + children + infants, total, passenger list)",
  lead_mismatch: "The passenger list does not have exactly one lead passenger",
  party_differs_from_booking: "iSell passenger count differs from the passengers on this booking",
  paid_less_than_recorded: "iSell shows less paid than Travana has recorded",
  // Receipts read by Travana's own iSell reader (flag only: money is never changed or removed because of these).
  isell_receipt_removed_in_travana: "A payment that mirrors an iSell receipt was deleted in Travana, so it was not added back",
  isell_receipt_changed_in_travana: "A payment that mirrors an iSell receipt was edited in Travana, so it was left as staff set it",
  isell_receipt_changed_in_isell: "An iSell receipt now shows a different amount or date than the payment Travana recorded for it",
  isell_receipt_missing_in_isell: "A receipt Travana recorded no longer appears in iSell",
  receipt_would_double_count: "An iSell receipt was not recorded because it would put Travana above what iSell shows as paid",
  receipt_not_a_payment: "iSell shows a receipt with a zero or negative amount; it was not recorded as a payment",
  receipt_recorded_elsewhere: "An iSell receipt is already recorded on another booking of this agency, so it was not added",
  isell_refund_seen: "iSell shows a refund on this booking; Travana does not record refunds automatically",
  isell_receipt_future: "An iSell receipt is dated in the future, so it was not recorded as a payment yet",
  isell_receipt_reversed: "An iSell receipt and an equal negative receipt cancel each other out, so neither was recorded",
  isell_lump_edited_kept: "A payment from an earlier iSell check was edited by staff, so it was kept and not replaced by the receipts",
  isell_lump_not_replaced: "An earlier iSell top-up was kept because replacing it with the receipts would have lowered what is recorded as paid",
  isell_due_date_missing: "iSell shows no balance due date for this booking",
} as const;
export type IsellServerFlag = keyof typeof ISELL_SERVER_FLAG_LABELS;

export type IsellBalanceStatus = "due" | "overdue" | "paid";
/** "overview": only the iSell Overview tab was read (money, dates, status). "full": the whole booking (spec 2.0). */
export type IsellCheckScope = "full" | "overview" | "receipts";
export type IsellEmailSource = "passengers_tab" | "contact_tab" | "none";
export type IsellRequestReasonView = "after_booking" | "pre_balance" | "manual";

/** One failing field of a rejected push. */
export interface IsellFieldError {
  path: string;
  message: string;
}

/** One stored check as staff see it (no names, dates of birth, email address or account holder). */
export interface IsellCheckView {
  id: string;
  scope: IsellCheckScope;
  checkedAt: string;
  receivedAt: string;
  haysRef: string;
  currency: string;
  /** Null on an overview check unless the Overview tab showed a total. */
  grossTotalPence: number | null;
  grossPackagePence: number | null;
  depositPaidPence: number;
  depositMethod: string | null;
  depositDate: string | null;
  costingsDepositPence: number | null;
  balanceDuePence: number;
  /** iSell's own due date: shown next to ours, never copied over it. */
  paymentDueDate: string | null;
  departureDate: string;
  /** Derived in Europe/London when read (paid / overdue / due), not what Grok reported. */
  /** Null when iSell shows no due date and money is still owing: no "due" or "overdue" claim is made then. */
  balanceStatus: IsellBalanceStatus | null;
  directDebit: boolean;
  /** Booking details: null on an overview check (use the latest full check). */
  party: { adults: number; children: number; infants: number; total: number } | null;
  emailPresent: boolean | null;
  emailSource: IsellEmailSource | null;
  grokFlags: string[];
  serverFlags: { code: string; message: string }[];
  hotelName: string | null;
  resort: string | null;
}

export interface IsellComparisonLine {
  field: "total" | "paid" | "stillToPay" | "dueDate";
  label: string;
  ours: number | string | null;
  theirs: number | string | null;
  /** Pence for money lines, YYYY-MM-DD for the date line. */
  unit: "pence" | "date";
  differs: boolean;
}

export interface IsellRequestView {
  id: string;
  reason: IsellRequestReasonView;
  targetDate: string;
  firstRequestedOn: string;
  /** When Travana last asked: creation time, refreshed when a manual request is pressed again the same day. */
  requestedAt: string;
  status: "open" | "fulfilled" | "no_reply";
  attempts: number;
  dispatchStatus: "not_configured" | "sent" | "failed" | "queued" | "reader";
}

/** GET /bookings/:id/isell-checks */
export interface BookingIsellChecksView {
  latest: IsellCheckView | null;
  /**
   * The newest FULL check (hotel, resort, party, email presence): the panel merges it with the money of `latest`. May be
   * the same check as `latest`; null when no full check has been stored.
   */
  latestFull: IsellCheckView | null;
  /** Every check kept (24 months), newest first, the latest included. */
  history: IsellCheckView[];
  /** Our figures against iSell's latest; null when there is no check yet. */
  comparison: IsellComparisonLine[] | null;
  requests: IsellRequestView[];
  /** The agency has an unrevoked iSell token or an enabled routine: "Check iSell now" works. */
  grokSetUp: boolean;
  /**
   * Why "Check iSell now" cannot be pressed for the agency's way of reading iSell (platform not connected, paused, plan
   * without the feature). Null = nothing blocks it. The message is the button's tooltip.
   */
  requestBlock: { code: string; message: string } | null;
  /**
   * Derived at read time (never stored): set when Travana has MORE recorded as paid than iSell's latest check shows
   * (a refund, a correction, or staff over-recording). Payments are never reduced automatically.
   */
  paidWarning: { isellPence: number; recordedPence: number; message: string } | null;
}

/**
 * GET (preview, queues nothing) and POST (queues) /balances/isell-check-all. `queued` is how many were (POST) or would be (GET) queued.
 * `estimatedMinutes` is an estimate only: ceil(queued / 50) * 2 (the reader works 50 bookings per agency every 2 minutes).
 */
export interface IsellCheckAllResult {
  queued: number;
  skipped: { noHaysRef: number; notLive: number; checkedToday: number; recentlyRequested: number };
  /** Every unpaid booking the caller can see, before any skipping. */
  total: number;
  estimatedMinutes: number;
  /** More than `maxPerPress` would be queued: the preview says so, the POST refuses. */
  overCap: boolean;
  maxPerPress: number;
}

/** POST /bookings/:id/isell-checks/request */
export interface IsellCheckRequestResult {
  requestedAt: string;
  /** True when the routine was triggered and Grok answered; false when it waits to be pulled (or the trigger failed). */
  dispatched: boolean;
  /** "queued": the platform bot was woken a moment ago, so this request is sent within 2 minutes (it is not lost). */
  dispatchStatus: "not_configured" | "sent" | "failed" | "queued" | "reader";
}
