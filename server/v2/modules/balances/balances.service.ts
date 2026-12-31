import {
  BALANCE_ERRORS,
  DEFAULT_BALANCE_FILTER,
  BALANCE_LIMITS,
  type BalanceDetail,
  type BalancePage,
  type BalancePaymentLine,
  type BalanceRow,
  type BalancesSummary,
  type BookingPaymentsView,
  type BulkRemindersInput,
  type BulkRemindersResult,
  type MoveDueDateResult,
  type SendOutcome,
  type SendReminderResult,
} from "@shared/balances/balances.contract";
import { notSent } from "../customer-messaging/customer-messaging-balance-send.service";
import { AppError } from "../../utils/error-handler";
import { ukDateString, ukMonthEnd, ukMonthName, ukStartOfMonth } from "../../utils/london-dates";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { assertBookingReadable } from "../booking/booking-access";
import { resolveAccess, resolveAccessFor } from "../departures/departures.service";
import { balanceRemindersRepository } from "./balance-reminders.repository";
import { balanceRemindersService } from "./balance-reminders.service";
import {
  amountRefusal,
  dueMoveRefusal,
  formatPounds,
  latestAllowedDue,
  canMoveDue,
  nextStageOf,
  paidStateOf,
  paymentDateRefusal,
  paymentFits,
  paymentLabels,
  statusOf,
} from "./balances.math";
import { balancesRepository } from "./balances.repository";
import type { BalanceAccess, CoreRow, OwingBookingRef, PaymentRecord } from "./balances.types";
import type { EditPaymentBody, ListQuery, MoveDueDateBody, RecordPaymentBody, SendReminderBody, SummaryQuery } from "./balances.validator";

const WALLET_ID = "wallet-credit";

const clientName = (c: CoreRow): string => `${c.firstName} ${c.surename}`.trim();

/** Admins (an org admin, or a platform admin inside the agency) may undo an old paid mark. */
function isAdmin(scope: Scope): boolean {
  return scope.orgRole === "org_admin" || scope.orgRole === "platform_admin";
}

/** The booking's own money as the API states it (a booking paid by the old tick shows as fully paid). */
function moneyOf(c: CoreRow) {
  const state = paidStateOf({ totalPence: c.totalPence, paidPence: c.paidPence, legacyTick: c.legacyTick });
  const paidPence = state.paidVia === "tick" ? Math.max(c.paidPence, c.totalPence) : c.paidPence;
  const pct = state.paidVia === "tick" ? 100 : state.pctPaid;
  return { state, paidPence, pct };
}

/** A booking in the caller's organisation, or 404; a manager's other shop is 403. Never trusts ids from the body. */
async function loadScoped(scope: Scope, bookingId: string, now: Date): Promise<{ access: BalanceAccess; core: CoreRow }> {
  const access = resolveAccess(scope);
  const core = await balancesRepository.findCore(access.orgId, bookingId, ukDateString(now));
  if (!core) throw new AppError(BALANCE_ERRORS.notFound, 404);
  if (access.branchId && core.branchId !== access.branchId) throw new AppError("No access to that shop's booking", 403);
  return { access, core };
}

function toRow(c: CoreRow, sent: Awaited<ReturnType<typeof balanceRemindersRepository.listSent>>, last: { paidAt: string; method: PaymentRecord["method"] } | undefined): BalanceRow {
  const { state, paidPence, pct } = moneyOf(c);
  const mine = sent.filter((s) => s.bookingId === c.bookingId && s.cycle === c.cycle);
  return {
    bookingId: c.bookingId,
    transactionId: c.transactionId,
    clientId: c.clientId,
    clientName: clientName(c),
    destination: c.destination,
    haysRef: c.haysRef,
    passengers: c.passengers,
    agent: c.agentId ? { id: c.agentId, name: c.agentName ?? "Unknown" } : null,
    travelDate: c.travelDate,
    daysToTravel: c.daysToTravel,
    dueDate: c.effectiveDue,
    defaultDueDate: c.defaultDue,
    movedFrom: c.overrideDue && c.overrideDue !== c.defaultDue ? c.defaultDue : null,
    daysToDue: c.daysToDue,
    totalPence: c.totalPence,
    paidPence,
    stillToPayPence: state.stillToPayPence,
    pctPaid: pct,
    status: statusOf(state, c.daysToDue),
    paidVia: state.paidVia,
    lastPayment: last ?? null,
    reminders: {
      cycle: c.cycle,
      sent: mine.map((s) => ({ stage: s.stage, at: s.createdAt.toISOString(), byName: s.sentByName, channel: s.channel === "sms" ? "sms" : s.channel === "wa_link" ? "wa_link" : "whatsapp" })),
      nextStage: state.owing ? nextStageOf(mine.length) : null,
    },
  };
}

async function buildRows(orgId: string, cores: CoreRow[]): Promise<BalanceRow[]> {
  const ids = cores.map((c) => c.bookingId);
  const [sent, last] = await Promise.all([balanceRemindersRepository.listSent(orgId, ids), balancesRepository.latestPayments(orgId, ids)]);
  return cores.map((c) => toRow(c, sent, last.get(c.bookingId)));
}

function paymentLines(c: CoreRow, payments: PaymentRecord[]): BalancePaymentLine[] {
  const labels = paymentLabels(
    payments.map((p) => ({ id: p.id, amountPence: p.amountPence, paidAt: p.paidAt, createdAt: p.createdAt })),
    c.totalPence,
    c.walletPence,
  );
  const lines: BalancePaymentLine[] = payments.map((p) => ({
    id: p.id,
    amountPence: p.amountPence,
    method: p.method,
    paidAt: p.paidAt,
    note: p.note,
    label: labels.get(p.id) ?? "Part payment",
    editable: true,
    createdByName: p.createdByName,
    createdAt: p.createdAt.toISOString(),
    fromIsell: p.source === "isell",
    isellCheckedOn: p.source === "isell" && p.isellCheckedAt ? ukDateString(p.isellCheckedAt) : null,
  }));
  if (c.walletPence > 0) {
    lines.push({
      id: WALLET_ID,
      amountPence: c.walletPence,
      method: "wallet_credit",
      paidAt: c.createdDay ?? c.travelDate,
      note: null,
      label: "Wallet credit",
      editable: false,
      createdByName: null,
      createdAt: null,
      fromIsell: false,
      isellCheckedOn: null,
    });
  }
  return lines;
}

/** Re-reads the booking after a write and builds its detail (404 if it is gone). */
async function reloadDetail(orgId: string, bookingId: string, now: Date): Promise<BalanceDetail> {
  const today = ukDateString(now);
  const core = await balancesRepository.findCore(orgId, bookingId, today);
  if (!core) throw new AppError(BALANCE_ERRORS.notFound, 404);
  return detailOf(orgId, core, today);
}

async function detailOf(orgId: string, core: CoreRow, today: string): Promise<BalanceDetail> {
  const [[row], payments, changes] = await Promise.all([
    buildRows(orgId, [core]),
    balancesRepository.listPayments(orgId, core.bookingId),
    balancesRepository.listDueChanges(orgId, core.bookingId),
  ]);
  return {
    ...(row as BalanceRow),
    payments: paymentLines(core, payments),
    dueChanges: changes.map((c) => ({
      from: c.fromDate,
      to: c.toDate,
      reason: c.reason,
      restarted: c.restartedReminders,
      clientTold: c.clientTold,
      byName: c.changedByName,
      at: c.createdAt.toISOString(),
    })),
    ...(core.createdDay ? { bookedOn: core.createdDay } : {}),
    latestAllowedDue: latestAllowedDue(core.travelDate),
    canMoveDue: canMoveDue(core.travelDate, today),
    legacyTick: core.legacyTick ? { byName: core.legacyTickByName, at: core.legacyTickAt ? core.legacyTickAt.toISOString() : null } : null,
  };
}

/** Records who did what; never carries a message text. */
function logPayment(scope: Scope, action: "balance.payment_recorded" | "balance.payment_edited" | "balance.payment_deleted", core: CoreRow, amountPence: number): void {
  const verb = action === "balance.payment_recorded" ? "Recorded" : action === "balance.payment_edited" ? "Edited" : "Deleted";
  activityLogService.recordEntity(scope, action, { type: "booking", id: core.bookingId, label: clientName(core) }, {
    summary: `${verb} a ${formatPounds(amountPence)} payment`,
    metadata: { amountPence },
  });
}

/** Everything a payment write checks, under the booking's lock, against the money as it is right now. */
async function inLock<T>(scope: Scope, bookingId: string, now: Date, work: (core: CoreRow, orgId: string) => Promise<T>): Promise<T> {
  const { access, core: head } = await loadScoped(scope, bookingId, now);
  if (!head.isLive) throw new AppError(BALANCE_ERRORS.notLive, 409);
  return balancesRepository.withTransaction(async () => {
    await balancesRepository.lockState(access.orgId, bookingId);
    const core = await balancesRepository.findCore(access.orgId, bookingId, ukDateString(now));
    if (!core) throw new AppError(BALANCE_ERRORS.notFound, 404);
    return work(core, access.orgId);
  });
}

function assertDate(paidAt: string, core: CoreRow, now: Date): void {
  const refusal = paymentDateRefusal(paidAt, ukDateString(now), core.createdDay);
  if (refusal) throw new AppError(refusal, 400);
}

export const balancesService = {
  async summary(scope: Scope, query: SummaryQuery, now: Date = new Date()): Promise<BalancesSummary> {
    const access = await resolveAccessFor(scope, query.branchId);
    const today = ukDateString(now);
    const [s, collected, agents] = await Promise.all([
      balancesRepository.summary(access, today),
      balancesRepository.collectedBetween(access, ukDateString(ukStartOfMonth(now)), ukDateString(ukMonthEnd(now))),
      balancesRepository.listAgents(access, today),
    ]);
    return {
      today,
      monthLabel: ukMonthName(now),
      totalOwingPence: s.totalOwingPence,
      owingCount: s.owingCount,
      overduePence: s.overduePence,
      overdueCount: s.overdueCount,
      collectedThisMonthPence: collected,
      buckets: {
        overdue: { pence: s.overduePence, count: s.overdueCount, travelWithin14: s.overdueTravelWithin14 },
        week: { pence: s.weekPence, count: s.weekCount },
        month: { pence: s.monthPence, count: s.monthCount },
        later: { pence: s.laterPence, count: s.laterCount },
      },
      paidInFullCount: s.paidInFullCount,
      noTotalCount: s.noTotalCount,
      bulkEligibleCount: s.bulkEligibleCount,
      bulkCap: BALANCE_LIMITS.bulkCap,
      bulkWillSendCount: Math.min(s.bulkEligibleCount, BALANCE_LIMITS.bulkCap),
      agents,
    };
  },

  /**
   * Every owing booking the caller can see (an admin: the agency; a shop manager: their shop), ignoring the list's filters.
   * Feeds "Check unpaid in iSell". Same scope and same owing rule as the list and summary.
   */
  async listOwingForIsell(scope: Scope, now: Date = new Date()): Promise<OwingBookingRef[]> {
    return balancesRepository.listOwingForIsell(resolveAccess(scope), ukDateString(now));
  },

  async list(scope: Scope, query: ListQuery, now: Date = new Date()): Promise<BalancePage> {
    const access = await resolveAccessFor(scope, query.branchId);
    const pageSize = query.pageSize ? Number(query.pageSize) : BALANCE_LIMITS.pageSize;
    const page = query.page ? Number(query.page) : 1;
    const result = await balancesRepository.listPage(access, ukDateString(now), {
      filter: query.filter ?? DEFAULT_BALANCE_FILTER,
      agentId: query.agentId ?? null,
      q: query.q?.trim() || null,
      dueFrom: query.dueFrom ?? null,
      dueTo: query.dueTo ?? null,
      page,
      pageSize,
    });
    return { rows: await buildRows(access.orgId, result.rows), total: result.total, page, pageSize };
  },

  async detail(scope: Scope, bookingId: string, now: Date = new Date()): Promise<BalanceDetail> {
    const { access, core } = await loadScoped(scope, bookingId, now);
    return detailOf(access.orgId, core, ukDateString(now));
  },

  async recordPayment(scope: Scope, bookingId: string, body: RecordPaymentBody, now: Date = new Date()): Promise<BalanceDetail> {
    const orgId = await inLock(scope, bookingId, now, async (core, org) => {
      const state = paidStateOf({ totalPence: core.totalPence, paidPence: core.paidPence, legacyTick: core.legacyTick });
      if (state.paidInFull) throw new AppError(BALANCE_ERRORS.alreadyPaid, 409);
      const amountRefused = amountRefusal(body.amountPence);
      if (amountRefused) throw new AppError(amountRefused, 400);
      assertDate(body.paidAt, core, now);
      if (body.amountPence > state.stillToPayPence) throw new AppError(BALANCE_ERRORS.overStillToPay(formatPounds(state.stillToPayPence)), 400);
      const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
      await balancesRepository.insertPayment({
        orgId: org,
        bookingId,
        amountPence: body.amountPence,
        method: body.method,
        paidAt: body.paidAt,
        note: body.note?.trim() || null,
        userId: scope.userId,
        userName,
      });
      logPayment(scope, "balance.payment_recorded", core, body.amountPence);
      return org;
    });
    return reloadDetail(orgId, bookingId, now);
  },

  async editPayment(scope: Scope, bookingId: string, paymentId: string, body: EditPaymentBody, now: Date = new Date()): Promise<BalanceDetail> {
    const orgId = await inLock(scope, bookingId, now, async (core, org) => {
      const payment = await balancesRepository.findPayment(org, bookingId, paymentId);
      if (!payment) throw new AppError(BALANCE_ERRORS.paymentNotFound, 404);
      const amount = body.amountPence ?? payment.amountPence;
      const amountRefused = amountRefusal(amount);
      if (amountRefused) throw new AppError(amountRefused, 400);
      if (body.paidAt !== undefined) assertDate(body.paidAt, core, now);
      const other = core.paidPence - payment.amountPence;
      const tickCounts = core.legacyTick && amount > payment.amountPence;
      if (tickCounts || !paymentFits(amount, core.totalPence, other, payment.amountPence)) {
        const room = tickCounts ? 0 : Math.max(0, core.totalPence - other);
        throw new AppError(BALANCE_ERRORS.overStillToPay(formatPounds(room)), 400);
      }
      await balancesRepository.updatePayment(org, bookingId, paymentId, {
        ...(body.amountPence !== undefined ? { amountPence: body.amountPence } : {}),
        ...(body.method !== undefined ? { method: body.method } : {}),
        ...(body.paidAt !== undefined ? { paidAt: body.paidAt } : {}),
        ...(body.note !== undefined ? { note: body.note?.trim() || null } : {}),
      }, scope.userId);
      logPayment(scope, "balance.payment_edited", core, amount);
      return org;
    });
    return reloadDetail(orgId, bookingId, now);
  },

  async deletePayment(scope: Scope, bookingId: string, paymentId: string, now: Date = new Date()): Promise<BalanceDetail> {
    const orgId = await inLock(scope, bookingId, now, async (core, org) => {
      const payment = await balancesRepository.findPayment(org, bookingId, paymentId);
      if (!payment) throw new AppError(BALANCE_ERRORS.paymentNotFound, 404);
      await balancesRepository.softDeletePayment(org, bookingId, paymentId, scope.userId);
      logPayment(scope, "balance.payment_deleted", core, payment.amountPence);
      return org;
    });
    return reloadDetail(orgId, bookingId, now);
  },

  async moveDueDate(scope: Scope, bookingId: string, body: MoveDueDateBody, now: Date = new Date()): Promise<MoveDueDateResult> {
    const today = ukDateString(now);
    const moved = await inLock(scope, bookingId, now, async (core, org) => {
      // Only a booking that still owes has a due date to move (paid in full, or no price: 409), checked under the lock.
      if (!paidStateOf({ totalPence: core.totalPence, paidPence: core.paidPence, legacyTick: core.legacyTick }).owing) {
        throw new AppError(BALANCE_ERRORS.nothingOwed, 409);
      }
      const refusal = dueMoveRefusal({ newDue: body.dueDate, currentDue: core.effectiveDue, travelDate: core.travelDate, todayYmd: today });
      if (refusal) throw new AppError(refusal.message, refusal.status);
      const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
      await balancesRepository.setDueOverride(org, bookingId, body.dueDate, body.restartReminders, scope.userId);
      return { org, userName, from: core.effectiveDue };
    });
    // The new date is in force: the customer message (if asked) carries it.
    const after = await balancesRepository.findCore(moved.org, bookingId, today);
    if (!after) throw new AppError(BALANCE_ERRORS.notFound, 404);
    // A message that cannot be sent never undoes the move: it is reported as not sent.
    const newDateMessage = body.tellClient
      ? await balanceRemindersService.sendNewDate(scope, after, body.channel).catch((): SendOutcome => notSent("whatsapp", "send_failed"))
      : null;
    await balancesRepository.insertDueChange({
      orgId: moved.org,
      bookingId,
      fromDate: moved.from,
      toDate: body.dueDate,
      reason: body.reason?.trim() || null,
      restartedReminders: body.restartReminders,
      clientTold: body.tellClient,
      clientToldStatus: newDateMessage ? (newDateMessage.status === "not_sent" ? "not_sent" : newDateMessage.status) : null,
      userId: scope.userId,
      userName: moved.userName,
    });
    activityLogService.recordEntity(scope, "balance.due_moved", { type: "booking", id: bookingId, label: clientName(after) }, {
      summary: `Moved the balance due date from ${moved.from} to ${body.dueDate}`,
      metadata: { from: moved.from, to: body.dueDate, restarted: body.restartReminders, clientTold: body.tellClient },
    });
    return { detail: await detailOf(moved.org, after, today), newDateMessage };
  },

  async sendReminder(scope: Scope, bookingId: string, body: SendReminderBody, now: Date = new Date()): Promise<SendReminderResult> {
    const { access, core } = await loadScoped(scope, bookingId, now);
    if (!core.isLive) throw new AppError(BALANCE_ERRORS.notLive, 409);
    const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
    const { outcome } = await balanceRemindersService.sendOne(
      scope,
      bookingId,
      body.stage,
      { ...(body.channel ? { channel: body.channel } : {}), batchId: null, allowHandOver: true, userName },
      now,
    );
    return { outcome, detail: await reloadDetail(access.orgId, bookingId, now) };
  },

  bulkReminders(scope: Scope, input: BulkRemindersInput, now: Date = new Date()): Promise<BulkRemindersResult> {
    return balanceRemindersService.bulk(scope, input, now);
  },

  /** "Undo paid mark": an admin takes back an old Fully paid tick (it stops counting; the payments rule decides). */
  async undoLegacyPaid(scope: Scope, bookingId: string, now: Date = new Date()): Promise<BalanceDetail> {
    if (!isAdmin(scope)) throw new AppError("Only an admin can undo a paid mark", 403);
    const orgId = await inLock(scope, bookingId, now, async (core, org) => {
      if (!core.legacyTick) throw new AppError(BALANCE_ERRORS.noTickToUndo, 409);
      const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
      await balancesRepository.clearLegacyPaid(org, bookingId, scope.userId, userName);
      activityLogService.recordEntity(scope, "balance.legacy_paid_undone", { type: "booking", id: bookingId, label: clientName(core) }, { summary: "Undid a Fully paid mark" });
      return org;
    });
    return reloadDetail(orgId, bookingId, now);
  },

  /**
   * The amount still to pay on a booking, in pence, for the SMS merge field {{balance_due}}: THE shared rule (total incl.
   * extras and active upsells, minus payments and wallet credit; 0 when paid in full). Null when the booking is unknown or
   * has no price (nothing sensible to say). A trusted, system-side read: the caller already tied the booking to its client.
   */
  async stillToPayForMessage(bookingId: string, now: Date = new Date()): Promise<number | null> {
    const core = await balancesRepository.findCoreReadable(bookingId, ukDateString(now));
    if (!core) return null;
    const state = paidStateOf({ totalPence: core.totalPence, paidPence: core.paidPence, legacyTick: core.legacyTick });
    return state.noTotal ? null : state.stillToPayPence;
  },

  /** Read-only payments of one booking for any staff member who can read the booking (the booking page card). */
  async bookingPayments(scope: Scope, bookingId: string, now: Date = new Date()): Promise<BookingPaymentsView> {
    // Fail closed: no agency in scope (a platform admin outside one) reads nothing, and the read is always bounded by the
    // caller's own agency, whatever assertBookingReadable lets through for an unscoped caller.
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    await assertBookingReadable(bookingId, scope);
    const core = await balancesRepository.findCore(scope.orgId, bookingId, ukDateString(now));
    if (!core) throw new AppError(BALANCE_ERRORS.notFound, 404);
    const payments = await balancesRepository.listPayments(scope.orgId, bookingId);
    const { state, paidPence } = moneyOf(core);
    return {
      totalPence: core.totalPence,
      paidPence,
      stillToPayPence: state.stillToPayPence,
      paidInFull: state.paidInFull,
      paidVia: state.paidVia,
      dueDate: core.effectiveDue,
      payments: paymentLines(core, payments),
    };
  },
};
