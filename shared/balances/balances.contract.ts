// Balances page: the contract between server/v2/modules/balances and client/src/features/balances.
// Every money figure is an integer number of pence (`*Pence`); the client formats it. Dates are YYYY-MM-DD (London days).
// Responses use the standard successResponse envelope.

/** "due" (Balances due) = owing and overdue or due within BALANCE_LIMITS.monthDays. "later" is a bucket only, not a filter. */
export const BALANCE_FILTERS = ["due", "all", "overdue", "week", "month", "paid"] as const;
export type BalanceFilter = (typeof BALANCE_FILTERS)[number];
export const DEFAULT_BALANCE_FILTER: BalanceFilter = "due";

/** The buckets an owing booking falls in, by days to its due date (see bucketOf in balances.math). */
export const BALANCE_BUCKETS = ["overdue", "week", "month", "later"] as const;
export type BalanceBucket = (typeof BALANCE_BUCKETS)[number];

export type BalanceStatus = BalanceBucket | "paid" | "no_total";

export const PAYMENT_METHODS = ["card", "bank_transfer", "cash"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** The wallet-credit row (read-only) carries this method instead. */
export type PaymentRowMethod = PaymentMethod | "wallet_credit";

export const BALANCE_LIMITS = {
  pageSize: 25,
  maxPageSize: 100,
  maxPage: 100_000,
  /** Longest search text, after trimming. */
  maxQuery: 80,
  maxNote: 200,
  maxReason: 200,
  /** Largest single payment: £999,999.99. */
  maxPaymentPence: 99_999_999,
  /** Most reminders one bulk press sends. */
  bulkCap: 200,
  /** The balance may not be due later than this many days before travel. */
  dueLatestDaysBeforeTravel: 14,
  /** Upper edge of the "due this week" bucket (days to due, inclusive). */
  weekDays: 6,
  /** Upper edge of the "due this month" bucket (days to due, inclusive). */
  monthDays: 31,
  /** A booking whose travel date is this close or closer counts in "travel within 2 weeks". */
  travelSoonDays: 14,
} as const;

export const REMINDER_STAGES = [1, 2, 3] as const;
export type ReminderStage = (typeof REMINDER_STAGES)[number];

/** Channels a reminder can go by. wa_link is the hand-over wa.me link of a single send. */
export type ReminderChannelChoice = "whatsapp" | "sms";

export type SendOutcome =
  | { status: "sent"; channel: "whatsapp" | "sms" }
  | { status: "not_sent"; channel: "whatsapp" | "sms"; reason: string; message: string }
  | { status: "fallback"; channel: "whatsapp"; text: string; waLink: string };

/** Plain-words errors, shared so the client can show the same text the server refuses with. */
export const BALANCE_ERRORS = {
  overStillToPay: (stillToPay: string) => `That is more than the ${stillToPay} still to pay.`,
  alreadyPaid: "This booking is already paid in full.",
  notLive: "This booking is not live, so it cannot take payments.",
  amountInvalid: "Enter an amount of at least 1p, in pounds and pence.",
  amountTooBig: "That amount is too large.",
  dateFuture: "A payment cannot be dated in the future.",
  dateBeforeBooking: "A payment cannot be dated before the booking was made.",
  dueAfterToday: "Pick a new date after today.",
  dueTooLate: (latest: string) => `The balance must be paid by ${latest}, 2 weeks before they travel.`,
  dueSame: "That is already the due date.",
  dueRange: "The From date must be on or before the To date.",
  dueTooLateToMove: "It is too late to move the due date: it cannot be later than 2 weeks before they travel.",
  staleStage: "This reminder has already moved on. Refresh and try again.",
  nothingOwed: "Nothing is owed on this booking, so there is no balance due date to move.",
  noReminderNow: "There is nothing to remind this customer about.",
  bulkChanged: "The list changed while you were confirming. Check the new count and try again.",
  bulkTooSoon: "A bulk send just went out. Wait a minute before sending again.",
  notFound: "Booking not found",
  paymentNotFound: "Payment not found",
  fullyPaidMoved: "Record payments on Balances instead of ticking Fully paid.",
  noTickToUndo: "There is no paid mark to undo on this booking.",
} as const;

export interface BalancesSummary {
  /** London today. */
  today: string;
  /** e.g. "December" (London month of today). */
  monthLabel: string;
  totalOwingPence: number;
  owingCount: number;
  overduePence: number;
  overdueCount: number;
  /** Payments dated in the London month, on live bookings in scope (travelled ones included). */
  collectedThisMonthPence: number;
  buckets: {
    overdue: { pence: number; count: number; travelWithin14: number };
    week: { pence: number; count: number };
    month: { pence: number; count: number };
    later: { pence: number; count: number };
  };
  paidInFullCount: number;
  noTotalCount: number;
  /** Overdue bookings with a reminder still to send (whole scope, not the list filters). */
  bulkEligibleCount: number;
  /** The most one bulk press sends (200). */
  bulkCap: number;
  /** How many of bulkEligibleCount the next press will actually send: min(bulkEligibleCount, bulkCap). */
  bulkWillSendCount: number;
  agents: { id: string; name: string }[];
}

export interface ReminderSent {
  stage: ReminderStage;
  /** ISO instant. */
  at: string;
  byName: string | null;
  channel: "whatsapp" | "sms" | "wa_link";
}

export interface BalanceRow {
  bookingId: string;
  transactionId: string;
  clientId: string;
  clientName: string;
  destination: string | null;
  haysRef: string;
  /** Adults + children + infants. */
  passengers: number;
  agent: { id: string; name: string } | null;
  travelDate: string;
  daysToTravel: number;
  /** The effective due date: the moved date, else the operator-weeks date. */
  dueDate: string;
  defaultDueDate: string;
  /** The default date when the due date has been moved, else null. */
  movedFrom: string | null;
  daysToDue: number;
  totalPence: number;
  paidPence: number;
  stillToPayPence: number;
  /** Whole percent paid, floored, 0 when the total is not above 0. */
  pctPaid: number;
  status: BalanceStatus;
  paidVia: "payments" | "tick" | null;
  lastPayment: { paidAt: string; method: PaymentRowMethod } | null;
  reminders: { cycle: number; sent: ReminderSent[]; nextStage: ReminderStage | null };
}

export interface BalancePaymentLine {
  /** The wallet-credit row has the id "wallet-credit". */
  id: string;
  amountPence: number;
  method: PaymentRowMethod;
  paidAt: string;
  note: string | null;
  /** Deposit | Balance | Part payment | Wallet credit (derived, never stored). */
  label: string;
  /** False for the wallet-credit row. */
  editable: boolean;
  createdByName: string | null;
  /** ISO instant. */
  createdAt: string | null;
  /** Topped up from an iSell check (shown as "From iSell"); staff can still edit or delete it like any payment. */
  fromIsell: boolean;
  /** London day of the iSell check it came from; null for staff payments (or when that check was purged). */
  isellCheckedOn: string | null;
}

export interface BalanceDueChange {
  from: string;
  to: string;
  reason: string | null;
  restarted: boolean;
  clientTold: boolean;
  byName: string | null;
  /** ISO instant. */
  at: string;
}

export interface BalanceDetail extends BalanceRow {
  /** Newest first. */
  payments: BalancePaymentLine[];
  dueChanges: BalanceDueChange[];
  /** The London day the booking was made: the earliest a payment may be dated (YYYY-MM-DD). */
  bookedOn?: string;
  /** travel date minus 14 days. */
  latestAllowedDue: string;
  /** False when the latest allowed date has already passed (or is today). */
  canMoveDue: boolean;
  /** Set when an old "Fully paid" tick is what makes this booking paid (an admin can undo it). */
  legacyTick: { byName: string | null; at: string | null } | null;
}

export interface BalancePage {
  rows: BalanceRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BookingPaymentsView {
  totalPence: number;
  paidPence: number;
  stillToPayPence: number;
  paidInFull: boolean;
  paidVia: "payments" | "tick" | null;
  dueDate: string;
  payments: BalancePaymentLine[];
}

export interface RecordPaymentInput {
  amountPence: number;
  method: PaymentMethod;
  paidAt: string;
  note?: string;
}

export interface EditPaymentInput {
  amountPence?: number;
  method?: PaymentMethod;
  paidAt?: string;
  note?: string | null;
}

export interface MoveDueDateInput {
  dueDate: string;
  reason?: string;
  restartReminders: boolean;
  tellClient: boolean;
  channel?: ReminderChannelChoice;
}

export interface MoveDueDateResult {
  detail: BalanceDetail;
  newDateMessage: SendOutcome | null;
}

export interface SendReminderInput {
  stage: ReminderStage;
  channel?: ReminderChannelChoice;
}

export interface SendReminderResult {
  outcome: SendOutcome;
  detail: BalanceDetail;
}

export interface BulkRemindersInput {
  branchId?: string;
  expectedCount: number;
}

export interface BulkReminderResult {
  bookingId: string;
  clientName: string;
  stage: ReminderStage;
  outcome: SendOutcome;
}

export interface BulkRemindersResult {
  batchId: string;
  sent: number;
  notSent: number;
  /** Eligible customers beyond the cap of this press (they wait for the next one). 0 when everyone was in. */
  remaining: number;
  results: BulkReminderResult[];
}
