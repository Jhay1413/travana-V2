import { BALANCE_ERRORS } from "@shared/balances/balances.contract";
import { formatPence, parseAmountToPence } from "./money";
import { METHOD_LABELS } from "./labels";
import type { PaymentMethod } from "../types";

export type PaymentFormResult = { ok: true; pence: number } | { ok: false; error: string };

/**
 * Checks the record / edit payment form before it is sent: an amount above £0, no more than `maxPence`, and a date from the
 * booking day to today (never in the future). The server checks again.
 */
export function checkPaymentForm(args: {
  amountText: string;
  paidAt: string;
  today: string;
  bookedOn?: string;
  maxPence: number;
}): PaymentFormResult {
  const parsed = parseAmountToPence(args.amountText);
  if (!parsed.ok) return parsed;
  if (parsed.pence > args.maxPence) return { ok: false, error: BALANCE_ERRORS.overStillToPay(formatPence(args.maxPence)) };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.paidAt)) return { ok: false, error: "Pick the day the money arrived." };
  if (args.paidAt > args.today) return { ok: false, error: BALANCE_ERRORS.dateFuture };
  if (args.bookedOn && args.paidAt < args.bookedOn) return { ok: false, error: BALANCE_ERRORS.dateBeforeBooking };
  return { ok: true, pence: parsed.pence };
}

/** "Record full balance" when the amount clears what is left, else "Record payment". */
export function recordLabel(amountText: string, stillToPayPence: number): string {
  const parsed = parseAmountToPence(amountText);
  return parsed.ok && parsed.pence >= stillToPayPence ? "Record full balance" : "Record payment";
}

/** "£500 from Karen Lowe recorded by card. £2,700 still to pay." (no receipt sentence: nothing is sent to the customer). */
export function recordedText(args: { pence: number; clientName: string; method: PaymentMethod; leftPence: number }): string {
  const { pence, clientName, method, leftPence } = args;
  const tail = leftPence <= 0 ? "Paid in full." : `${formatPence(leftPence)} still to pay.`;
  return `${formatPence(pence)} from ${clientName} recorded by ${METHOD_LABELS[method].toLowerCase()}. ${tail}`;
}
