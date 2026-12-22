import type { PaymentMethod } from "@shared/balances/balances.contract";
import type { IsellServerFlag } from "@shared/isell-check/isell-check.contract";
import type { IsellReaderReceipt } from "@shared/isell-check/isell-reader.contract";
import { daysUntil } from "../departures/departures.math";
import { mapDepositMethod } from "./isell-check.payments";

// iSell receipts -> Travana payments. PURE: no I/O. The service applies the plan inside the booking's money lock.
//
// Rules (owner decisions, 21 Dec):
//  - one booking_payments row per receipt, amount = the receipt's Total Value; a zero or negative receipt is never a payment;
//  - a receipt is added ONCE (unique per agency, deleted rows included): a payment that exists for it (even deleted, even edited)
//    is never re-added or changed, only flagged;
//  - an unlinked staff payment with the same amount within 3 days of the receipt is linked to it instead of adding a row;
//  - a negative receipt cancels an equal positive one within 7 days (both are left out and flagged);
//  - a receipt dated after today, or already recorded on another booking, is not recorded;
//  - inserts never push the recorded total (real payments only, wallet credit is left out) above what iSell shows as paid;
//  - old lump "From iSell" top-ups (source isell, no receipt id) are replaced by the receipts, but NEVER when that would lower
//    what is recorded as paid (the invariant: recordedAfter >= min(recordedBefore, iSell paid)), and never when staff edited them;
//  - receipts that change or disappear in iSell, and refunds, are FLAG ONLY.

export const LINK_WINDOW_DAYS = 3;
export const REVERSAL_WINDOW_DAYS = 7;

/** A payment of the booking as the reconciliation sees it (deleted rows included). */
export interface ReceiptPaymentFact {
  id: string;
  amountPence: number;
  paidAt: string;
  source: "staff" | "isell";
  isellReceiptId: string | null;
  deleted: boolean;
  /** Staff changed it after it was created. */
  edited: boolean;
  createdAt: Date;
}

export interface PlannedReceiptPayment {
  receiptId: string;
  amountPence: number;
  method: PaymentMethod;
  paidAt: string;
  note: string;
}

export interface PlannedLink {
  paymentId: string;
  receiptId: string;
  amountPence: number;
}

export interface PlannedReplacement {
  paymentId: string;
  amountPence: number;
}

export interface ReceiptPlan {
  inserts: PlannedReceiptPayment[];
  links: PlannedLink[];
  replacements: PlannedReplacement[];
  flags: IsellServerFlag[];
  /** What Travana will have recorded as paid (real payments) once the plan is applied. */
  recordedAfterPence: number;
  /** Sum of the receipts that count (what iSell shows as paid on this booking). */
  isellPaidPence: number;
}

export interface ReconcileInput {
  receipts: IsellReaderReceipt[];
  refundCount: number;
  payments: ReceiptPaymentFact[];
  /** Receipt ids this agency already has on ANOTHER booking: they are not recorded here and do not count. */
  elsewhereIds?: ReadonlySet<string>;
  /** London day: a receipt dated later is not recorded yet. */
  todayYmd: string;
}

function receiptNote(receipt: IsellReaderReceipt, mapped: boolean): string {
  const raw = receipt.method.trim();
  const base = `iSell receipt #${receipt.id}`;
  return (mapped || !raw ? base : `${base} (method: ${raw})`).slice(0, 200);
}

const byDateThenId = (a: IsellReaderReceipt, b: IsellReaderReceipt): number => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1);

/** The best unclaimed staff payment for a receipt: closest date, then earliest created, then id. */
function pickLinkCandidate(receipt: IsellReaderReceipt, payments: ReceiptPaymentFact[], claimed: Set<string>): ReceiptPaymentFact | null {
  let best: { p: ReceiptPaymentFact; gap: number } | null = null;
  for (const p of payments) {
    if (p.deleted || p.source === "isell" || p.isellReceiptId !== null || claimed.has(p.id)) continue;
    if (p.amountPence !== receipt.totalPence) continue;
    const gap = Math.abs(daysUntil(receipt.date, p.paidAt));
    if (gap > LINK_WINDOW_DAYS) continue;
    if (
      !best ||
      gap < best.gap ||
      (gap === best.gap && (p.createdAt.getTime() < best.p.createdAt.getTime() || (p.createdAt.getTime() === best.p.createdAt.getTime() && p.id < best.p.id)))
    ) {
      best = { p, gap };
    }
  }
  return best ? best.p : null;
}

/** Pairs each negative receipt with an equal positive one within 7 days (closest date). Returns the ids that cancel out. */
function pairReversals(receipts: IsellReaderReceipt[]): Set<string> {
  const cancelled = new Set<string>();
  const negatives = receipts.filter((r) => r.totalPence < 0).sort(byDateThenId);
  for (const neg of negatives) {
    let best: { r: IsellReaderReceipt; gap: number } | null = null;
    for (const pos of receipts) {
      if (pos.totalPence !== -neg.totalPence || cancelled.has(pos.id)) continue;
      const gap = Math.abs(daysUntil(pos.date, neg.date));
      if (gap > REVERSAL_WINDOW_DAYS) continue;
      if (!best || gap < best.gap || (gap === best.gap && byDateThenId(pos, best.r) < 0)) best = { r: pos, gap };
    }
    if (best) {
      cancelled.add(best.r.id);
      cancelled.add(neg.id);
    }
  }
  return cancelled;
}

interface Attempt {
  links: PlannedLink[];
  inserts: PlannedReceiptPayment[];
  replacements: PlannedReplacement[];
  recordedAfterPence: number;
  flags: Set<IsellServerFlag>;
}

/** Decides what to write for one booking's receipts. Idempotent: a second run over the result plans nothing new. */
export function reconcileReceipts(input: ReconcileInput): ReceiptPlan {
  const { payments, todayYmd } = input;
  const elsewhere = input.elsewhereIds ?? new Set<string>();
  const baseFlags = new Set<IsellServerFlag>();
  if (input.refundCount > 0) baseFlags.add("isell_refund_seen");

  // 1. What counts: not on another booking, not dated in the future.
  const counted: IsellReaderReceipt[] = [];
  for (const r of input.receipts) {
    if (elsewhere.has(r.id)) {
      baseFlags.add("receipt_recorded_elsewhere");
      continue;
    }
    if (r.date > todayYmd) {
      baseFlags.add("isell_receipt_future");
      continue;
    }
    counted.push(r);
  }

  // 2. A negative cancels an equal positive nearby: both are left out.
  const cancelled = pairReversals(counted);
  if (cancelled.size > 0) baseFlags.add("isell_receipt_reversed");
  const working = counted.filter((r) => !cancelled.has(r.id));
  if (working.some((r) => r.totalPence <= 0)) baseFlags.add("receipt_not_a_payment");

  const isellPaidPence = working.reduce((s, r) => s + r.totalPence, 0);
  const positives = working.filter((r) => r.totalPence > 0).sort(byDateThenId);
  const workingIds = new Set(working.map((r) => r.id));
  const recordedBefore = payments.filter((p) => !p.deleted).reduce((s, p) => s + p.amountPence, 0);

  const byReceipt = new Map<string, ReceiptPaymentFact[]>();
  for (const p of payments) {
    if (p.isellReceiptId === null) continue;
    const list = byReceipt.get(p.isellReceiptId);
    if (list) list.push(p);
    else byReceipt.set(p.isellReceiptId, [p]);
  }

  // Lump top-ups: an edited one is kept; the rest may be replaced (only when the receipts show money).
  const lumps = payments.filter((p) => !p.deleted && p.source === "isell" && p.isellReceiptId === null);
  const editedLumps = lumps.filter((p) => p.edited);
  // A receipt left out (on another booking, or dated in the future) is real money iSell shows, so coverage of a lump cannot be
  // proven: the lump is then kept.
  const leftOutMoney = input.receipts.some((r) => r.totalPence > 0 && (elsewhere.has(r.id) || r.date > todayYmd));
  const unedited = lumps.filter((p) => !p.edited);
  const replaceable = positives.length > 0 && !leftOutMoney ? unedited : [];
  if (leftOutMoney && unedited.length > 0) baseFlags.add("isell_lump_not_replaced");
  if (editedLumps.length > 0 && positives.length > 0) baseFlags.add("isell_lump_edited_kept");

  const attempt = (replace: boolean): Attempt => {
    const flags = new Set<IsellServerFlag>();
    const replacements: PlannedReplacement[] = replace ? replaceable.map((p) => ({ paymentId: p.id, amountPence: p.amountPence })) : [];
    const replacedPence = replacements.reduce((s, r) => s + r.amountPence, 0);
    const claimed = new Set<string>();
    const links: PlannedLink[] = [];
    const wanted: PlannedReceiptPayment[] = [];
    for (const receipt of positives) {
      const existing = byReceipt.get(receipt.id);
      if (existing && existing.length > 0) {
        const live = existing.find((p) => !p.deleted);
        if (!live) {
          flags.add("isell_receipt_removed_in_travana");
          continue;
        }
        const dateDiffers = live.source === "isell" && live.paidAt !== receipt.date;
        if (live.amountPence !== receipt.totalPence || dateDiffers) flags.add(live.edited ? "isell_receipt_changed_in_travana" : "isell_receipt_changed_in_isell");
        continue;
      }
      const match = pickLinkCandidate(receipt, payments, claimed);
      if (match) {
        claimed.add(match.id);
        links.push({ paymentId: match.id, receiptId: receipt.id, amountPence: match.amountPence });
        continue;
      }
      const { method, mapped } = mapDepositMethod(receipt.method);
      wanted.push({ receiptId: receipt.id, amountPence: receipt.totalPence, method, paidAt: receipt.date, note: receiptNote(receipt, mapped) });
    }
    let room = isellPaidPence - (recordedBefore - replacedPence);
    const inserts: PlannedReceiptPayment[] = [];
    for (const w of wanted) {
      if (w.amountPence <= room) {
        inserts.push(w);
        room -= w.amountPence;
      } else {
        flags.add("receipt_would_double_count");
      }
    }
    return { links, inserts, replacements, recordedAfterPence: recordedBefore - replacedPence + inserts.reduce((s, i) => s + i.amountPence, 0), flags };
  };

  // Replace the lumps only when that leaves at least as much recorded as before (or as iSell shows, if less).
  let chosen = attempt(replaceable.length > 0);
  if (replaceable.length > 0 && chosen.recordedAfterPence < Math.min(recordedBefore, isellPaidPence)) {
    chosen = attempt(false);
    baseFlags.add("isell_lump_not_replaced");
  }

  // A receipt Travana recorded that iSell no longer shows: flag only.
  for (const p of payments) {
    if (!p.deleted && p.isellReceiptId !== null && !workingIds.has(p.isellReceiptId) && !elsewhere.has(p.isellReceiptId) && !input.receipts.some((r) => r.id === p.isellReceiptId)) {
      baseFlags.add("isell_receipt_missing_in_isell");
    }
  }

  const flags = new Set<IsellServerFlag>([...baseFlags, ...chosen.flags]);
  if (chosen.recordedAfterPence > isellPaidPence) flags.add("paid_less_than_recorded");

  return { inserts: chosen.inserts, links: chosen.links, replacements: chosen.replacements, flags: Array.from(flags), recordedAfterPence: chosen.recordedAfterPence, isellPaidPence };
}
