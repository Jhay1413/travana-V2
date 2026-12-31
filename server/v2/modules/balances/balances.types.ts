import type { BalanceFilter, PaymentMethod } from "@shared/balances/balances.contract";

/** A booking that still owes money: just what "check it in iSell" needs. */
export interface OwingBookingRef {
  bookingId: string;
  haysRef: string;
  isLive: boolean;
}

/** Who may see balances: always an organisation, optionally narrowed to one shop (the departures access). */
export interface BalanceAccess {
  orgId: string;
  branchId: string | null;
}

/**
 * One booking's money and dates as the database computes them (see balances.sql): all money in whole pence, the due
 * dates as YYYY-MM-DD text. The TypeScript rules (balances.math) turn this into the API rows.
 */
export interface CoreRow {
  bookingId: string;
  transactionId: string;
  clientId: string;
  orgId: string;
  branchId: string | null;
  isLive: boolean;
  firstName: string;
  surename: string;
  destination: string | null;
  haysRef: string;
  passengers: number;
  agentId: string | null;
  agentName: string | null;
  travelDate: string;
  /** The London day the booking was made (a payment may not be dated before it). */
  createdDay: string | null;
  defaultDue: string;
  overrideDue: string | null;
  effectiveDue: string;
  daysToDue: number;
  daysToTravel: number;
  totalPence: number;
  /** Live payments plus wallet credit. */
  paidPence: number;
  walletPence: number;
  /** The old Fully paid tick is set and has not been undone by an admin. */
  legacyTick: boolean;
  legacyTickByName: string | null;
  legacyTickAt: Date | null;
  cycle: number;
  /** Reminders already sent (sent or fallback) in the current cycle. */
  sentInCycle: number;
  shopPhone: string | null;
  orgName: string | null;
}

export interface ListQueryInput {
  filter: BalanceFilter;
  agentId: string | null;
  q: string | null;
  /** Effective due date range, inclusive; null or absent = open. */
  dueFrom?: string | null;
  dueTo?: string | null;
  page: number;
  pageSize: number;
}

export interface CorePage {
  rows: CoreRow[];
  total: number;
}

export interface SummaryRaw {
  totalOwingPence: number;
  owingCount: number;
  overduePence: number;
  overdueCount: number;
  overdueTravelWithin14: number;
  weekPence: number;
  weekCount: number;
  monthPence: number;
  monthCount: number;
  laterPence: number;
  laterCount: number;
  paidInFullCount: number;
  noTotalCount: number;
  bulkEligibleCount: number;
}

export interface PaymentRecord {
  id: string;
  amountPence: number;
  method: PaymentMethod;
  paidAt: string;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
  /** 'isell' when it was topped up from an iSell check (shown as "From iSell"); staff-typed ones are 'staff'. */
  source: "staff" | "isell";
  /** When the iSell check it came from was taken (read from the check; null when it has since been purged). */
  isellCheckedAt: Date | null;
}

export interface DueChangeRecord {
  fromDate: string;
  toDate: string;
  reason: string | null;
  restartedReminders: boolean;
  clientTold: boolean;
  changedByName: string | null;
  createdAt: Date;
}

export interface ReminderRecord {
  bookingId: string;
  stage: 1 | 2 | 3;
  cycle: number;
  channel: string;
  status: string;
  sentByName: string | null;
  createdAt: Date;
}

export interface LockedState {
  reminderCycle: number;
  dueDateOverride: string | null;
}

export interface NewPayment {
  orgId: string;
  bookingId: string;
  amountPence: number;
  method: PaymentMethod;
  paidAt: string;
  note: string | null;
  userId: string | null;
  userName: string | null;
  /** Default 'staff'. 'isell' payments carry the id of the check they were topped up from. */
  source?: "staff" | "isell";
  isellCheckId?: string | null;
  /** The iSell receipt this payment mirrors (reader payments, or a staff payment linked to a receipt). */
  isellReceiptId?: string | null;
}

export interface PaymentPatch {
  amountPence?: number;
  method?: PaymentMethod;
  paidAt?: string;
  note?: string | null;
}

/** A payment as the iSell receipts reconciliation reads it (deleted rows included). */
export interface ReceiptPaymentRecord {
  id: string;
  amountPence: number;
  paidAt: string;
  source: "staff" | "isell";
  isellReceiptId: string | null;
  deleted: boolean;
  edited: boolean;
  createdAt: Date;
}
