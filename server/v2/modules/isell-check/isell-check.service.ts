import type { BookingIsellCheckRequestRow, BookingIsellCheckRow } from "@shared/schema";
import {
  ISELL_ERROR_CODES,
  ISELL_LIMITS,
  ISELL_SERVER_FLAG_LABELS,
  type BookingIsellChecksView,
  type IsellBalanceStatus,
  type IsellCheckScope,
  type IsellCheckView,
  type IsellComparisonLine,
  type IsellEmailSource,
  type IsellRequestView,
  type IsellServerFlag,
} from "@shared/isell-check/isell-check.contract";
import { AppError } from "../../utils/error-handler";
import { normaliseHaysRef } from "@shared/booking-refs";
import { requireHaysRef } from "../../utils/hays-ref";
import { ukDateString } from "../../utils/london-dates";
import type { Scope } from "../../utils/scope";
import { assertBookingReadable, assertBookingWritable } from "../booking/booking-access";
import { bookingRepository } from "../booking/booking.repository";
import { commissionPence, overrideViewOf, totalExUpsellsPence, type BookingMoneyParts, type CurrentFigures } from "./isell-check.override";
import { formatPounds, penceToDecimal, toPence } from "../balances/balances.math";
import { balancesRepository } from "../balances/balances.repository";
import { balancesService } from "../balances/balances.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import { ISELL_PAYMENT_ACTOR, mapDepositMethod, paidLessMessage, paidOnOf, paymentNote, planTopUp, shortDay, unreadFactsOf, type TopUpPlan, type UnreadFacts } from "./isell-check.payments";
import { reconcileReceipts } from "./isell-check.receipts";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckRepository, type NewIsellCheck } from "./isell-check.repository";
import { deriveBalanceStatus, deriveDirectDebit, serverFlagsOf } from "./isell-check.math";
import type { BatchItemResult, BookingMatch, IsellCheckInput, ParsedIsellCheck, SubmitResult } from "./isell-check.types";

type Resolution = { kind: "matched"; booking: BookingMatch } | { kind: "unmatched" } | { kind: "ambiguous" };
type Processed = { kind: "stored"; result: SubmitResult } | { kind: "stale" } | { kind: "unmatched" } | { kind: "ambiguous" };

/** The read-back a machine caller gets: spec-shaped (snake_case), money in pounds, no personal data. */
export interface IsellReadBack {
  isell_reference: string;
  checked_at: string;
  departure_date: string;
  payment_due_date: string | null;
  /** "overview" when only the Overview tab was read (then party and email_present are null). */
  scope: IsellCheckScope;
  pricing: { currency: string; gross_total_price: number | null };
  payments: { deposit_paid: number; balance_due: number; balance_status: IsellBalanceStatus | null; direct_debit: boolean };
  party: { adults: number; children: number; infants: number; total_passengers: number } | null;
  email_present: boolean | null;
  flags: string[];
}

export interface PendingCheck {
  hays_ref: string;
  reason: string;
  target_date: string;
}

const requireCanonical = (ref: string): string | null => (normaliseHaysRef(ref) === ref ? ref : null);

const pounds = (pence: number): number => pence / 100;

/**
 * Which booking of THIS agency a HAY ref means. A booking Travana has an open request for wins (it asked about exactly that
 * one); otherwise exactly one live booking must carry the ref. None = unmatched; several = ambiguous (not stored).
 */
async function resolveBooking(orgId: string, haysRef: string): Promise<Resolution> {
  const [matches, open] = await Promise.all([
    isellCheckRepository.findLiveByHaysRef(orgId, haysRef),
    isellCheckRequestRepository.findOpenByRef(orgId, haysRef),
  ]);
  if (open.length > 0) {
    const pinnedIds = Array.from(new Set(open.map((r) => r.bookingId)));
    const pinned = (await isellCheckRepository.findLiveInOrg(orgId, pinnedIds)).filter((b) => b.haysRef === haysRef);
    if (pinned.length === 1) return { kind: "matched", booking: pinned[0] };
    if (pinned.length > 1) return { kind: "ambiguous" };
  }
  if (matches.length === 0) return { kind: "unmatched" };
  if (matches.length > 1) return { kind: "ambiguous" };
  return { kind: "matched", booking: matches[0] };
}

function toInsert(orgId: string, tokenId: string, booking: BookingMatch, c: IsellCheckInput, serverFlags: IsellServerFlag[]): NewIsellCheck {
  const opt = (v: number | null): string | null => (v === null ? null : penceToDecimal(v));
  return {
    orgId,
    bookingId: booking.bookingId,
    haysRef: c.haysRef,
    tokenId,
    checkedAt: c.checkedAt,
    scope: c.scope,
    currency: c.currency,
    grossPackagePrice: opt(c.grossPackagePence),
    grossTotalPrice: opt(c.grossTotalPence),
    serviceCharge: opt(c.serviceChargePence),
    promoDiscount: opt(c.promoDiscountPence),
    depositPaid: penceToDecimal(c.depositPaidPence),
    depositMethod: c.depositMethod,
    depositDate: c.depositDate,
    costingsDeposit: opt(c.costingsDepositPence),
    balanceDue: penceToDecimal(c.balanceDuePence),
    paymentDueDate: c.paymentDueDate,
    departureDate: c.departureDate,
    adults: c.adults,
    children: c.children,
    infants: c.infants,
    totalPassengers: c.totalPassengers,
    passengerListCount: c.passengerListCount,
    leadCount: c.leadCount,
    emailPresent: c.emailPresent,
    emailSource: c.emailSource,
    grokFlags: c.grokFlags,
    serverFlags,
    snapshot: c.snapshot,
  };
}

/** Matches, flags, stores (stale guard) and fulfils open requests, for one validated push of the token's agency. */
async function processOne(orgId: string, tokenId: string, c: IsellCheckInput): Promise<Processed> {
  const resolved = await resolveBooking(orgId, c.haysRef);
  if (resolved.kind !== "matched") return { kind: resolved.kind };
  const { booking } = resolved;
  // One transaction: the money lock (the same row Balances writes lock), what Travana has recorded, the check itself under
  // its stale guard, and the payment that tops Travana up to iSell's figure. Two checks for one booking run one after the
  // other, so the payments never add up to more than iSell's total.
  return isellCheckRepository.inTransaction(async (): Promise<Processed> => {
    await balancesRepository.lockState(orgId, booking.bookingId);
    const core = await balancesRepository.findCore(orgId, booking.bookingId, ukDateString(c.checkedAt));
    const recordedPence = core ? core.paidPence : null;
    const serverFlags = serverFlagsOf(c, { bookingPartySize: booking.partySize, recordedPaidPence: recordedPence });
    const stored = await isellCheckRepository.insertIfNewest(toInsert(orgId, tokenId, booking, c, serverFlags));
    if (!stored) return { kind: "stale" };
    if (recordedPence !== null) {
      await topUpPayment(orgId, booking.bookingId, stored.id, planTopUp(c.depositPaidPence, recordedPence), {
        depositMethod: c.depositMethod,
        depositDate: c.depositDate,
        checkedAt: c.checkedAt,
        unread: unreadFactsOf(c.scope, c.depositMethod, c.depositDate),
      });
    }
    await isellCheckRequestRepository.fulfilOpenForBooking(booking.bookingId, stored.id, ukDateString(c.checkedAt));
    return { kind: "stored", result: { status: stored.first ? "created" : "updated", checkId: stored.id, bookingId: booking.bookingId, serverFlags } };
  });
}

/** What one reader submission did, for the worker's summary. */
export type ReaderSubmitOutcome =
  | { kind: "stored"; result: SubmitResult; created: number; linked: number; replaced: number }
  | { kind: "stale" }
  | { kind: "unmatched" }
  | { kind: "ambiguous" };

/** The booking a reader job is for: the request's own booking when it is given and still matches, else the one live booking with the ref. */
async function resolveForReader(orgId: string, requestId: string | null, haysRef: string): Promise<Resolution> {
  if (requestId) {
    const job = await isellCheckRequestRepository.findJobById(requestId);
    if (job && job.orgId === orgId && job.haysRef === haysRef) {
      const [pinned] = await isellCheckRepository.findLiveInOrg(orgId, [job.bookingId]);
      return pinned && pinned.haysRef === haysRef ? { kind: "matched", booking: pinned } : { kind: "unmatched" };
    }
  }
  return resolveBooking(orgId, haysRef);
}

function toReaderInsert(orgId: string, booking: BookingMatch, read: IsellBookingRead, now: Date, serverFlags: IsellServerFlag[]): NewIsellCheck {
  const paidPence = read.receipts.reduce((s, r) => s + r.totalPence, 0);
  const newest = [...read.receipts].sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1)).pop() ?? null;
  return {
    orgId,
    bookingId: booking.bookingId,
    haysRef: read.haysRef,
    tokenId: null,
    checkedAt: now,
    scope: "receipts",
    source: "reader",
    receipts: read.receipts,
    refunds: read.refunds,
    isellBookingId: read.isellBookingId,
    currency: "GBP",
    // iSell's own total on the receipts page is paid + balance.
    grossTotalPrice: penceToDecimal(paidPence + read.balanceDuePence),
    depositPaid: penceToDecimal(paidPence),
    depositMethod: newest ? newest.method.slice(0, 60) : null,
    depositDate: newest ? newest.date : null,
    balanceDue: penceToDecimal(read.balanceDuePence),
    // iSell shows no due date for some bookings: stored as null (flagged), never invented.
    paymentDueDate: read.dueDate,
    departureDate: read.departureDate,
    isellTotalCost: read.totalCostPence == null ? null : penceToDecimal(read.totalCostPence),
    isellProfit: read.profitPence == null ? null : penceToDecimal(read.profitPence),
    grokFlags: [],
    serverFlags,
  };
}

interface DepositFacts {
  depositMethod: string | null;
  depositDate: string | null;
  checkedAt: Date;
  /** What an overview check did not read (method and/or date): said in the payment's note. */
  unread: UnreadFacts;
}

/**
 * Applies the plan: one payment for the shortfall, recorded by "iSell" (no user), linked to the check, and logged with the
 * amount only. A "less" or "none" plan changes nothing. Must run inside the booking's money lock.
 */
async function topUpPayment(orgId: string, bookingId: string, checkId: string, plan: TopUpPlan, facts: DepositFacts): Promise<void> {
  if (plan.kind !== "insert") return;
  const { method, mapped } = mapDepositMethod(facts.depositMethod);
  await balancesRepository.insertPayment({
    orgId,
    bookingId,
    amountPence: plan.amountPence,
    method,
    paidAt: paidOnOf(facts.depositDate, facts.checkedAt),
    note: paymentNote(facts.checkedAt, facts.depositMethod, mapped, facts.unread),
    userId: null,
    userName: ISELL_PAYMENT_ACTOR,
    source: "isell",
    isellCheckId: checkId,
  });
  activityLogService.record(
    { orgId, userId: null },
    { action: "isell.payment.recorded", entityType: "booking", entityId: bookingId, summary: `Payment of ${formatPounds(plan.amountPence)} recorded from iSell`, metadata: { amountPence: plan.amountPence } },
  );
}

function toView(r: BookingIsellCheckRow, todayYmd: string): IsellCheckView {
  const balanceDuePence = toPence(r.balanceDue);
  const costings = r.costingsDeposit === null ? null : toPence(r.costingsDeposit);
  return {
    id: r.id,
    scope: r.scope,
    checkedAt: r.checkedAt.toISOString(),
    receivedAt: r.receivedAt.toISOString(),
    haysRef: r.haysRef,
    currency: r.currency,
    grossTotalPence: r.grossTotalPrice === null ? null : toPence(r.grossTotalPrice),
    grossPackagePence: r.grossPackagePrice === null ? null : toPence(r.grossPackagePrice),
    totalCostPence: r.isellTotalCost == null ? null : toPence(r.isellTotalCost),
    profitPence: r.isellProfit == null ? null : toPence(r.isellProfit),
    depositPaidPence: toPence(r.depositPaid),
    depositMethod: r.depositMethod,
    depositDate: r.depositDate,
    costingsDepositPence: costings,
    balanceDuePence,
    paymentDueDate: r.paymentDueDate,
    departureDate: r.departureDate,
    balanceStatus: deriveBalanceStatus(balanceDuePence, r.paymentDueDate, todayYmd),
    directDebit: deriveDirectDebit(r.paymentDueDate, r.departureDate),
    party:
      r.adults === null || r.children === null || r.infants === null || r.totalPassengers === null
        ? null
        : { adults: r.adults, children: r.children, infants: r.infants, total: r.totalPassengers },
    emailPresent: r.emailPresent,
    emailSource: (r.emailSource as IsellEmailSource | null) ?? null,
    grokFlags: r.grokFlags,
    serverFlags: r.serverFlags.map((code) => ({ code, message: code in ISELL_SERVER_FLAG_LABELS ? ISELL_SERVER_FLAG_LABELS[code as IsellServerFlag] : code })),
    hotelName: r.snapshot?.accommodation.hotelName ?? null,
    resort: r.snapshot?.accommodation.resort ?? null,
  };
}

function toRequestView(r: BookingIsellCheckRequestRow): IsellRequestView {
  return {
    id: r.id,
    reason: r.reason,
    targetDate: r.targetDate,
    firstRequestedOn: r.firstRequestedOn,
    requestedAt: r.createdAt.toISOString(),
    status: r.fulfilledAt ? "fulfilled" : r.expiredAt ? "no_reply" : "open",
    attempts: r.attempts,
    dispatchStatus: r.dispatchStatus,
  };
}

function comparisonOf(
  latest: IsellCheckView,
  ours: { paidPence: number; stillToPayPence: number; dueDate: string },
  figures: BookingMoneyParts,
): IsellComparisonLine[] {
  const money = (field: "total" | "commission" | "paid" | "stillToPay", label: string, o: number, t: number | null): IsellComparisonLine => ({ field, label, ours: o, theirs: t, unit: "pence", differs: t !== null && o !== t });
  // Upsells are recorded separately and sit on top of iSell, so the total leaves them out.
  const total = money("total", "Total price", totalExUpsellsPence(figures), latest.totalCostPence ?? latest.grossTotalPence);
  if (figures.upsellsPence !== 0) total.note = `Not counting upsells of ${formatPounds(figures.upsellsPence)}`;
  // An overview check may not show a total: then iSell's side is "Not set" (an older full check's total could be months stale).
  return [
    total,
    money("commission", "Commission", commissionPence(figures), latest.profitPence),
    money("paid", "Paid so far", ours.paidPence, latest.depositPaidPence),
    money("stillToPay", "Still to pay", ours.stillToPayPence, latest.balanceDuePence),
    { field: "dueDate", label: "Balance due date", ours: ours.dueDate, theirs: latest.paymentDueDate, unit: "date", differs: latest.paymentDueDate !== null && ours.dueDate !== latest.paymentDueDate },
  ];
}

function retentionCutoff(now: Date): Date {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - ISELL_LIMITS.historyMonths);
  return d;
}

/** Whether the caller may edit the booking (the same test the override itself makes). */
async function mayEdit(scope: Scope, bookingId: string): Promise<boolean> {
  if (scope.orgRole === "social_media_manager") return false;
  try {
    await assertBookingWritable(bookingId, scope);
    return true;
  } catch (err) {
    if (err instanceof AppError) return false;
    throw err;
  }
}

export const isellCheckService = {
  /** The booking's own figures as they are now (read them again inside a money lock before writing). */
  async currentFigures(orgId: string, bookingId: string, todayYmd: string): Promise<CurrentFigures> {
    const [parts, core] = await Promise.all([bookingRepository.findMoneyParts(orgId, bookingId), balancesRepository.findCore(orgId, bookingId, todayYmd)]);
    if (!parts || !core) throw new AppError("Booking not found", 404);
    return { ...parts, dueDate: core.effectiveDue, travelDate: core.travelDate, isLive: core.isLive };
  },

  /** One push. Throws 404 (unmatched), 409 (ambiguous, or stale with code ISELL_CHECK_STALE). */
  async submit(orgId: string, tokenId: string, input: IsellCheckInput): Promise<SubmitResult> {
    const out = await processOne(orgId, tokenId, input);
    if (out.kind === "stored") return out.result;
    if (out.kind === "stale") throw new AppError("A newer check for this booking is already stored", 409, true, ISELL_ERROR_CODES.stale);
    if (out.kind === "ambiguous") throw new AppError("More than one booking has this HAY reference, so the check was not stored", 409, true, ISELL_ERROR_CODES.ambiguous);
    throw new AppError("No live booking with this HAY reference", 404, true, ISELL_ERROR_CODES.unmatched);
  },

  /**
   * One booking read by Travana's own iSell reader: stores the receipts check and turns the receipts into payments, all in ONE
   * transaction under the booking's money lock (so two checks racing for one booking run one after the other and the receipts
   * are recorded once). Old lump "From iSell" top-ups are replaced here, only because this booking's receipts were just read.
   */
  async submitFromReader(orgId: string, requestId: string | null, read: IsellBookingRead, now: Date = new Date()): Promise<ReaderSubmitOutcome> {
    const resolved = await resolveForReader(orgId, requestId, read.haysRef);
    if (resolved.kind !== "matched") return { kind: resolved.kind };
    const { booking } = resolved;
    const today = ukDateString(now);
    return isellCheckRepository.inTransaction(async (): Promise<ReaderSubmitOutcome> => {
      await balancesRepository.lockState(orgId, booking.bookingId);
      const core = await balancesRepository.findCore(orgId, booking.bookingId, today);
      if (!core) return { kind: "unmatched" };
      const [payments, elsewhere] = await Promise.all([
        balancesRepository.listPaymentsWithDeleted(orgId, booking.bookingId),
        balancesRepository.findReceiptIdsOnOtherBookings(orgId, booking.bookingId, read.receipts.map((r) => r.id)),
      ]);
      // Wallet credit is left out on purpose: only real payments are compared with iSell's receipts.
      const plan = reconcileReceipts({ receipts: read.receipts, refundCount: read.refunds.length, payments, elsewhereIds: elsewhere, todayYmd: today });
      const flags = new Set<IsellServerFlag>(plan.flags);
      if (read.dueDate && read.dueDate > read.departureDate) flags.add("due_after_departure");
      if (!read.dueDate) flags.add("isell_due_date_missing");
      const serverFlags = Array.from(flags);

      const stored = await isellCheckRepository.insertIfNewest(toReaderInsert(orgId, booking, read, now, serverFlags));
      if (!stored) return { kind: "stale" };

      const ctx = { orgId, userId: null };
      let replaced = 0;
      for (const r of plan.replacements) {
        if (!(await balancesRepository.replaceLumpPayment(orgId, booking.bookingId, r.paymentId, `Replaced by iSell receipts on ${shortDay(today)}`))) continue;
        replaced += 1;
        activityLogService.record(ctx, { action: "isell.payment.replaced", entityType: "booking", entityId: booking.bookingId, summary: `iSell top-up of ${formatPounds(r.amountPence)} replaced by the iSell receipts`, metadata: { amountPence: r.amountPence } });
      }
      let linked = 0;
      for (const l of plan.links) {
        if (!(await balancesRepository.linkPaymentToReceipt(orgId, booking.bookingId, l.paymentId, l.receiptId))) continue;
        linked += 1;
        activityLogService.record(ctx, { action: "isell.payment.linked", entityType: "booking", entityId: booking.bookingId, summary: `Payment of ${formatPounds(l.amountPence)} matched to an iSell receipt`, metadata: { amountPence: l.amountPence } });
      }
      let created = 0;
      for (const i of plan.inserts) {
        const id = await balancesRepository.insertReceiptPayment({
          orgId,
          bookingId: booking.bookingId,
          amountPence: i.amountPence,
          method: i.method,
          paidAt: i.paidAt,
          note: i.note,
          userId: null,
          userName: ISELL_PAYMENT_ACTOR,
          source: "isell",
          isellCheckId: stored.id,
          isellReceiptId: i.receiptId,
        });
        if (!id) continue;
        created += 1;
        activityLogService.record(ctx, { action: "isell.payment.recorded", entityType: "booking", entityId: booking.bookingId, summary: `Payment of ${formatPounds(i.amountPence)} recorded from an iSell receipt`, metadata: { amountPence: i.amountPence } });
      }
      await isellCheckRepository.cacheIsellBookingId(booking.bookingId, read.isellBookingId);
      await isellCheckRequestRepository.fulfilOpenForBooking(booking.bookingId, stored.id, today);
      return { kind: "stored", result: { status: stored.first ? "created" : "updated", checkId: stored.id, bookingId: booking.bookingId, serverFlags }, created, linked, replaced };
    });
  },

  /** A batch: one result per item, in order. One bad item never fails the others. */
  async submitBatch(orgId: string, tokenId: string, items: ParsedIsellCheck[]): Promise<BatchItemResult[]> {
    const results: BatchItemResult[] = [];
    for (const item of items) {
      if (!item.ok) {
        results.push({ isell_reference: item.ref, status: "invalid", errors: item.errors });
        continue;
      }
      const ref = item.data.haysRef;
      // Sequential on purpose: the same booking twice in one batch must meet the stale guard in order.
      const out = await processOne(orgId, tokenId, item.data);
      if (out.kind === "stored") results.push({ isell_reference: ref, status: out.result.status, flags: out.result.serverFlags });
      else results.push({ isell_reference: ref, status: out.kind });
    }
    return results;
  },

  /** What the token's agency has stored for a HAY ref: the latest figures with the derived status. No personal data. */
  async readBack(orgId: string, rawRef: string, now: Date = new Date()): Promise<IsellReadBack> {
    const ref = requireHaysRef(rawRef);
    const resolved = await resolveBooking(orgId, ref);
    if (resolved.kind === "unmatched") throw new AppError("No live booking with this HAY reference", 404, true, ISELL_ERROR_CODES.unmatched);
    if (resolved.kind === "ambiguous") throw new AppError("More than one booking has this HAY reference", 409, true, ISELL_ERROR_CODES.ambiguous);
    const row = await isellCheckRepository.latestForBooking(orgId, resolved.booking.bookingId);
    if (!row) throw new AppError("No check has been stored for this booking yet", 404, true, ISELL_ERROR_CODES.noCheck);
    const v = toView(row, ukDateString(now));
    return {
      isell_reference: ref,
      checked_at: v.checkedAt,
      departure_date: v.departureDate,
      payment_due_date: v.paymentDueDate,
      scope: v.scope,
      pricing: { currency: v.currency, gross_total_price: v.grossTotalPence === null ? null : pounds(v.grossTotalPence) },
      payments: { deposit_paid: pounds(v.depositPaidPence), balance_due: pounds(v.balanceDuePence), balance_status: v.balanceStatus, direct_debit: v.directDebit },
      party: v.party ? { adults: v.party.adults, children: v.party.children, infants: v.party.infants, total_passengers: v.party.total } : null,
      email_present: v.emailPresent,
      flags: [...v.serverFlags.map((f) => f.code), ...v.grokFlags],
    };
  },

  /** The bookings Travana is waiting on Grok for (HAY ref, why, for which day). No names. */
  async pendingChecks(orgId: string, now: Date = new Date()): Promise<PendingCheck[]> {
    // Only live bookings that have not departed (the repository filters on the London day).
    const open = await isellCheckRequestRepository.listOpenForOrg(orgId, ukDateString(now));
    const seen = new Set<string>();
    const out: PendingCheck[] = [];
    for (const r of open) {
      const key = `${r.haysRef}|${r.reason}|${r.targetDate}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ hays_ref: r.haysRef, reason: r.reason, target_date: r.targetDate });
    }
    return out;
  },

  /**
   * The booking panel: latest check, 24 months of history, our figures next to iSell's, and the open / fulfilled / no-reply
   * requests. Same audience as the booking itself (anyone who can read it, which is who sees its costings).
   */
  async forBooking(scope: Scope, bookingId: string, now: Date = new Date()): Promise<BookingIsellChecksView> {
    // Fail closed: no agency in scope reads nothing.
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    await assertBookingReadable(bookingId, scope);
    const today = ukDateString(now);
    const [rows, requests, ours, requestBlock, figures, canEdit] = await Promise.all([
      isellCheckRepository.listForBooking(scope.orgId, bookingId, retentionCutoff(now)),
      isellCheckRequestRepository.listForBooking(scope.orgId, bookingId),
      balancesService.bookingPayments(scope, bookingId, now),
      isellSettingsService.requestBlock(scope.orgId),
      isellCheckService.currentFigures(scope.orgId, bookingId, today),
      mayEdit(scope, bookingId),
    ]);
    // The newest check shows today's status; older ones show the status as it was on the day they were taken.
    const history = rows.map((r, i) => toView(r, i === 0 ? today : ukDateString(r.checkedAt)));
    const latest = history[0] ?? null;
    const latestFull = history.find((h) => h.scope === "full") ?? null;
    const paidWarning =
      latest && ours.paidPence > latest.depositPaidPence
        ? { isellPence: latest.depositPaidPence, recordedPence: ours.paidPence, message: paidLessMessage(latest.depositPaidPence, ours.paidPence) }
        : null;
    // The stored flag is a code; for the newest check its message carries the live figures.
    if (latest && paidWarning) latest.serverFlags = latest.serverFlags.map((f) => (f.code === "paid_less_than_recorded" ? { ...f, message: paidWarning.message } : f));
    return {
      latest,
      latestFull,
      history,
      comparison: latest ? comparisonOf(latest, ours, figures) : null,
      override: overrideViewOf(latest, figures, canEdit),
      requests: requests.slice(0, 50).map(toRequestView),
      // "Check iSell now" can be pressed: the agency's way of reading iSell is set up (own Grok Bot, or the connected platform bot).
      grokSetUp: requestBlock === null,
      requestBlock,
      paidWarning,
    };
  },

  /** How many requests of the agency wait for Grok, and how many were given up on in the last 30 days (live, upcoming bookings only). */
  async requestCounts(orgId: string, now: Date = new Date()): Promise<{ pending: number; noReply: number }> {
    return isellCheckRequestRepository.countsForOrg(orgId, ukDateString(now));
  },

  /**
   * One-off, safe to re-run: for each booking's NEWEST check, top Travana's payments up to iSell's figure exactly as a new
   * check would (live bookings only). Each booking runs in its own transaction under the money lock; a booking that
   * already matches (or has more recorded than iSell) is left alone, so a second run creates nothing.
   */
  async backfillPayments(now: Date = new Date()): Promise<{ checked: number; created: number; createdPence: number; lessThanRecorded: number; skipped: number }> {
    const out = { checked: 0, created: 0, createdPence: 0, lessThanRecorded: 0, skipped: 0 };
    const rows = await isellCheckRepository.listLatestPerBooking();
    for (const r of rows) {
      out.checked += 1;
      try {
        await isellCheckRepository.inTransaction(async () => {
          await balancesRepository.lockState(r.orgId, r.bookingId);
          const core = await balancesRepository.findCore(r.orgId, r.bookingId, ukDateString(now));
          if (!core || !core.isLive) {
            out.skipped += 1;
            return;
          }
          const plan = planTopUp(toPence(r.depositPaid), core.paidPence);
          if (plan.kind === "insert") {
            await topUpPayment(r.orgId, r.bookingId, r.id, plan, { depositMethod: r.depositMethod, depositDate: r.depositDate, checkedAt: r.checkedAt, unread: unreadFactsOf(r.scope, r.depositMethod, r.depositDate) });
            out.created += 1;
            out.createdPence += plan.amountPence;
          } else if (plan.kind === "less") out.lessThanRecorded += 1;
        });
      } catch (err) {
        out.skipped += 1;
        console.error(`[isell-check] backfill skipped one booking: ${err instanceof Error ? err.message : "error"}`);
      }
    }
    return out;
  },

  /**
   * One-off, safe to re-run: asks Travana's own reader to read the receipts of every live booking of a reader agency that still has
   * an old lump "From iSell" top-up. The worker reads them (slowly, per agency limits) and the receipts replace the lump. Nothing
   * is read or changed here; a second run only reopens today's requests, and a booking already converted has no lump left.
   */
  async enqueueReceiptBackfill(now: Date = new Date()): Promise<{ withLumps: number; queued: number; skippedNotReader: number; skippedNotLive: number; skippedNoRef: number }> {
    const out = { withLumps: 0, queued: 0, skippedNotReader: 0, skippedNotLive: 0, skippedNoRef: 0 };
    // Departed bookings are not read (the worker would never pick them up either).
    const rows = await balancesRepository.listBookingsWithLumpPayments(ukDateString(now));
    const modeByOrg = new Map<string, boolean>();
    for (const r of rows) {
      out.withLumps += 1;
      let reader = modeByOrg.get(r.orgId);
      if (reader === undefined) {
        reader = (await isellSettingsService.resolve(r.orgId)).mode === "reader";
        modeByOrg.set(r.orgId, reader);
      }
      if (!reader) {
        out.skippedNotReader += 1;
        continue;
      }
      const [live] = await isellCheckRepository.findLiveInOrg(r.orgId, [r.bookingId]);
      if (!live) {
        out.skippedNotLive += 1;
        continue;
      }
      if (requireCanonical(live.haysRef) === null) {
        out.skippedNoRef += 1;
        continue;
      }
      await isellCheckRequestRepository.upsertManual({ orgId: r.orgId, bookingId: r.bookingId, haysRef: live.haysRef, todayYmd: ukDateString(now), now, dispatchStatus: "reader" });
      out.queued += 1;
    }
    return out;
  },

  /** Deletes checks older than the 24-month retention. Returns how many. */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    return isellCheckRepository.purgeOlderThan(retentionCutoff(now));
  },
};
