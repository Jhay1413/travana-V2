import type { IsellCheckScope } from "@shared/isell-check/isell-check.contract";
import type { PaymentMethod } from "@shared/balances/balances.contract";
import { ukDateString } from "../../utils/london-dates";
import { formatPounds } from "../balances/balances.math";

// iSell is the source of truth for what the customer has paid. When a check is stored, Travana tops its own payment record
// up to iSell's figure: ONE booking_payments row for the shortfall (booking_payments stays the only record of money
// received; nothing about the check is copied onto it beyond a link). Pure rules here; the service applies them under the
// booking's lock.

export type TopUpPlan =
  | { kind: "none" }
  /** Travana has less recorded than iSell: add one payment for the difference. */
  | { kind: "insert"; amountPence: number }
  /** Travana has MORE recorded than iSell shows: change nothing, warn. */
  | { kind: "less"; isellPence: number; recordedPence: number };

/** `recordedPence` is everything Balances counts as paid (live payments plus wallet credit, the Balances rule). */
export function planTopUp(isellPaidPence: number, recordedPence: number): TopUpPlan {
  const diff = isellPaidPence - recordedPence;
  if (diff > 0) return { kind: "insert", amountPence: diff };
  if (diff < 0) return { kind: "less", isellPence: isellPaidPence, recordedPence };
  return { kind: "none" };
}

/** The warning staff read: "iSell shows £500 paid, Travana has £600 recorded". */
export function paidLessMessage(isellPence: number, recordedPence: number): string {
  return `iSell shows ${formatPounds(isellPence)} paid, Travana has ${formatPounds(recordedPence)} recorded`;
}

const CASH = /\bcash\b/i;
const BANK = /(bank|transfer|bacs|faster|chaps|direct\s*debit|standing\s*order|cheque|check\b)/i;
const CARD = /(card|visa|master\s*card|mastercard|amex|american\s*express|debit|credit|maestro|switch|solo|electron|paypal)/i;

/**
 * iSell's free-text receipt method onto Travana's three (card, bank transfer, cash). Cash first, then bank, then card.
 * Anything else is recorded as card (the commonest), with `mapped: false` so the raw text is kept in the note.
 */
export function mapDepositMethod(raw: string | null): { method: PaymentMethod; mapped: boolean } {
  const text = (raw ?? "").trim();
  if (CASH.test(text)) return { method: "cash", mapped: true };
  if (BANK.test(text)) return { method: "bank_transfer", mapped: true };
  if (CARD.test(text)) return { method: "card", mapped: true };
  return { method: "card", mapped: false };
}

/** The day the money arrived: iSell's deposit date, never later than the day of the check (a payment cannot be in the future). */
export function paidOnOf(depositDate: string | null, checkedAt: Date): string {
  const checkedOn = ukDateString(checkedAt);
  if (!depositDate) return checkedOn;
  return depositDate > checkedOn ? checkedOn : depositDate;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "7 Dec 2026". */
export function shortDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MON[m - 1]} ${y}`;
}

/** "From iSell check 18 Dec 2026" (plus "(Cheque 123)"-style raw method text only when it could not be mapped). Max 200 characters. */
export function paymentNote(checkedAt: Date, rawMethod: string | null, mapped: boolean, unread: UnreadFacts = { method: false, date: false }): string {
  const base = `From iSell check ${shortDay(ukDateString(checkedAt))}`;
  const raw = (rawMethod ?? "").trim();
  const withMethod = mapped || !raw ? base : `${base} (method: ${raw})`;
  const what = unread.method && unread.date ? "method and date" : unread.method ? "method" : unread.date ? "date" : null;
  return (what ? `${withMethod} — ${what} not read from iSell` : withMethod).slice(0, 200);
}

/** An Overview check may not show how or when the money was paid: the payment then falls back to card on the check day, and says so. */
export interface UnreadFacts {
  method: boolean;
  date: boolean;
}

/** What an overview check did not give (a full check always reads both, so nothing is "unread" there). */
export function unreadFactsOf(scope: IsellCheckScope, depositMethod: string | null, depositDate: string | null): UnreadFacts {
  return scope === "overview" ? { method: depositMethod === null, date: depositDate === null } : { method: false, date: false };
}

/** The label the payment shows as the person who recorded it. */
export const ISELL_PAYMENT_ACTOR = "iSell";
