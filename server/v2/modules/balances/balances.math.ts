import {
  BALANCE_ERRORS,
  BALANCE_LIMITS,
  type BalanceBucket,
  type BalanceStatus,
  type ReminderStage,
} from "@shared/balances/balances.contract";
import { daysUntil, finalBalanceDate } from "../departures/departures.math";

// THE TypeScript money and date rules of Balances. balances.sql.ts is the SQL twin of every rule here that the
// database evaluates; balances.paid-rule.integration.test.ts keeps the two equal over a matrix of bookings.

const DAY_MS = 86_400_000;

/** A numeric(10,2) value (string or number) as whole pence. null / junk = 0. */
export function toPence(raw: string | number | null | undefined): number {
  const n = typeof raw === "number" ? raw : parseFloat(String(raw ?? "0"));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Whole pence as the numeric(10,2) text the database stores, e.g. 12050 -> "120.50". */
export function penceToDecimal(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const abs = Math.abs(pence);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** £1,234 when the pence are 0, else £1,234.50 (the amount as staff read it in a refusal). */
export function formatPounds(pence: number): string {
  const abs = Math.abs(pence);
  const pounds = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = abs % 100;
  return `${pence < 0 ? "-" : ""}£${pounds}${rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

export interface TotalParts {
  salesPrice: string | number | null | undefined;
  discounts: string | number | null | undefined;
  serviceCharge: string | number | null | undefined;
  /** Extras not in the package (the 5 Nov rule). */
  extras: string | number | null | undefined;
  /** Active post-booking upsells' sales price. */
  upsells: string | number | null | undefined;
}

/** Booking total in pence: sales - discounts + service charge + extras not in the package + active upsells. */
export function totalPenceOf(p: TotalParts): number {
  return toPence(p.salesPrice) - toPence(p.discounts) + toPence(p.serviceCharge) + toPence(p.extras) + toPence(p.upsells);
}

export interface PaidFacts {
  totalPence: number;
  /** Live payments + wallet credit, in pence. */
  paidPence: number;
  /** The old "Fully paid" tick is set AND has not been undone by an admin. */
  legacyTick: boolean;
}

export interface PaidState {
  paidInFull: boolean;
  paidVia: "payments" | "tick" | null;
  stillToPayPence: number;
  /** Not paid in full and the total is not above 0: "No price set". */
  noTotal: boolean;
  /** Not paid in full and a total above 0: money is still to come in. */
  owing: boolean;
  pctPaid: number;
}

/** Paid in full = the tick counts, or the total is above 0 and the payments reach it. */
export function paidStateOf(f: PaidFacts): PaidState {
  const byPayments = f.totalPence > 0 && f.paidPence >= f.totalPence;
  const paidInFull = f.legacyTick || byPayments;
  const stillToPayPence = paidInFull ? 0 : Math.max(0, f.totalPence - f.paidPence);
  return {
    paidInFull,
    paidVia: !paidInFull ? null : byPayments ? "payments" : "tick",
    stillToPayPence,
    noTotal: !paidInFull && f.totalPence <= 0,
    owing: !paidInFull && f.totalPence > 0,
    pctPaid: pctPaid(f.paidPence, f.totalPence),
  };
}

/** Whole percent paid, floored (a part-paid booking never shows 100), capped at 100; 0 when the total is not above 0. */
export function pctPaid(paidPence: number, totalPence: number): number {
  if (totalPence <= 0 || paidPence <= 0) return 0;
  return Math.min(100, Math.floor((paidPence * 100) / totalPence));
}

/** The due date in force: a moved date, else the operator-weeks date (14 weeks when there is no operator link). */
export function effectiveDue(override: string | null, travelDate: string, weeks: number | null): string {
  return override ?? finalBalanceDate(travelDate, weeks);
}

/** Bucket of an owing booking by days to its due date: overdue < 0, week 0-6, month 7-31, later 32+. */
export function bucketOf(daysToDue: number): BalanceBucket {
  if (daysToDue < 0) return "overdue";
  if (daysToDue <= BALANCE_LIMITS.weekDays) return "week";
  if (daysToDue <= BALANCE_LIMITS.monthDays) return "month";
  return "later";
}

export function statusOf(state: PaidState, daysToDue: number): BalanceStatus {
  if (state.paidInFull) return "paid";
  if (state.noTotal) return "no_total";
  return bucketOf(daysToDue);
}

/** Latest day the balance may fall due: travel date minus 14 days. */
export function latestAllowedDue(travelDate: string): string {
  return new Date(Date.parse(`${travelDate}T00:00:00Z`) - BALANCE_LIMITS.dueLatestDaysBeforeTravel * DAY_MS).toISOString().slice(0, 10);
}

/** The date can be moved only while the latest allowed day is still ahead. */
export function canMoveDue(travelDate: string, todayYmd: string): boolean {
  return latestAllowedDue(travelDate) > todayYmd;
}

export interface DueMoveCheck {
  newDue: string;
  currentDue: string;
  travelDate: string;
  todayYmd: string;
}

/** The refusal for a due-date move, or null when it is allowed. `status` is the HTTP code. */
export function dueMoveRefusal(c: DueMoveCheck): { status: number; message: string } | null {
  const latest = latestAllowedDue(c.travelDate);
  if (latest <= c.todayYmd) return { status: 409, message: BALANCE_ERRORS.dueTooLateToMove };
  if (c.newDue <= c.todayYmd) return { status: 400, message: BALANCE_ERRORS.dueAfterToday };
  if (c.newDue > latest) return { status: 400, message: BALANCE_ERRORS.dueTooLate(formatLongDate(latest)) };
  if (c.newDue === c.currentDue) return { status: 400, message: BALANCE_ERRORS.dueSame };
  return null;
}

/** 14 March 2027 (the date as the refusal sentence writes it). */
export function formatLongDate(ymd: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${ymd}T00:00:00Z`));
}

/** The refusal for a payment date, or null. A payment is dated from the booking's created day up to today. */
export function paymentDateRefusal(paidAt: string, todayYmd: string, createdYmd: string | null): string | null {
  if (paidAt > todayYmd) return BALANCE_ERRORS.dateFuture;
  if (createdYmd && paidAt < createdYmd) return BALANCE_ERRORS.dateBeforeBooking;
  return null;
}

/** The refusal for an amount in pence, or null. */
export function amountRefusal(amountPence: number): string | null {
  if (!Number.isInteger(amountPence) || amountPence < 1) return BALANCE_ERRORS.amountInvalid;
  if (amountPence > BALANCE_LIMITS.maxPaymentPence) return BALANCE_ERRORS.amountTooBig;
  return null;
}

export interface LabelInput {
  id: string;
  amountPence: number;
  paidAt: string;
  createdAt: Date | string | null;
}

/**
 * Deposit | Balance | Part payment, derived (never stored): in paid_at then created_at order the first payment is the
 * Deposit, the one that takes the running total to the booking total or past it is the Balance, any other is a Part
 * payment. `priorPence` is money already counted before the first payment (wallet credit).
 */
export function paymentLabels(payments: LabelInput[], totalPence: number, priorPence = 0): Map<string, string> {
  const ordered = [...payments].sort((a, b) =>
    a.paidAt.localeCompare(b.paidAt) || String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")) || a.id.localeCompare(b.id));
  const out = new Map<string, string>();
  let running = priorPence;
  ordered.forEach((p, i) => {
    running += p.amountPence;
    if (totalPence > 0 && running >= totalPence) out.set(p.id, "Balance");
    else out.set(p.id, i === 0 ? "Deposit" : "Part payment");
  });
  return out;
}

/** Reminders already sent (sent or fallback) in the current cycle -> the next stage, or null after the third. */
export function nextStageOf(sentInCycle: number): ReminderStage | null {
  if (sentInCycle < 0 || sentInCycle > 2) return null;
  return (sentInCycle + 1) as ReminderStage;
}

/** daysToDue / daysToTravel: whole London days from today (negative = past). */
export function daysFromToday(todayYmd: string, ymd: string): number {
  return daysUntil(todayYmd, ymd);
}

/**
 * Whether a payment of `amountPence` fits: it may bring the booking to its total but not past it. `otherPaidPence` is
 * everything paid EXCEPT this payment (wallet credit included). An edit that does not raise the amount always fits.
 */
export function paymentFits(amountPence: number, totalPence: number, otherPaidPence: number, oldAmountPence = 0): boolean {
  if (amountPence <= oldAmountPence) return true;
  return amountPence <= Math.max(0, totalPence - otherPaidPence);
}
