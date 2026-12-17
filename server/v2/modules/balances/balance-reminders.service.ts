import { randomUUID } from "node:crypto";
import { BALANCE_ERRORS, BALANCE_LIMITS, type BulkReminderResult, type BulkRemindersInput, type BulkRemindersResult, type ReminderStage, type SendOutcome } from "@shared/balances/balances.contract";
import { AppError } from "../../utils/error-handler";
import { createGate } from "../../utils/concurrency-gate";
import { ukDateString } from "../../utils/london-dates";
import { createRecentSendGuard } from "../../utils/recent-send-guard";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import type { BalancePurpose } from "../customer-messaging/customer-messaging.types";
import { customerMessagingBalanceSendService, notSent } from "../customer-messaging/customer-messaging-balance-send.service";
import { resolveAccessFor } from "../departures/departures.service";
import { balanceRemindersRepository } from "./balance-reminders.repository";
import { formatLongDate, formatPounds, nextStageOf, paidStateOf } from "./balances.math";
import { balancesRepository } from "./balances.repository";
import type { CoreRow } from "./balances.types";

const STAGE_PURPOSE: Record<ReminderStage, BalancePurpose> = {
  1: "balance_chase_1",
  2: "balance_chase_2",
  3: "balance_chase_final",
};

const bulkGuard = createRecentSendGuard(60_000);

/** A reservation that never settled (the server stopped mid-send) is released as not sent after this long. */
const PENDING_ABANDONED_AFTER_MS = 10 * 60_000;

function factsFor(core: CoreRow, stillToPayPence: number) {
  return {
    firstName: core.firstName,
    destination: core.destination,
    bookingReference: core.haysRef,
    departureDate: formatLongDate(core.travelDate),
    balanceDueDate: formatLongDate(core.effectiveDue),
    balanceAmount: formatPounds(stillToPayPence),
    agencyName: core.orgName,
    shopPhone: core.shopPhone,
  };
}

const clientName = (c: CoreRow): string => `${c.firstName} ${c.surename}`.trim();

export interface SendOneOptions {
  channel?: "whatsapp" | "sms";
  batchId: string | null;
  allowHandOver: boolean;
  userName: string | null;
}

export const balanceRemindersService = {
  /**
   * One reminder for a booking the caller has already proven is in scope. Re-checks the stage under the booking's lock
   * (409 when the screen is stale), sends by the channel order, and writes the outcome. A reminder that was not
   * delivered does not move the stage.
   */
  async sendOne(scope: Scope, bookingId: string, stage: ReminderStage, opts: SendOneOptions, now: Date): Promise<{ outcome: SendOutcome; core: CoreRow }> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const orgId = scope.orgId;
    const today = ukDateString(now);
    // Under the booking's lock: re-read the money, check the stage and RESERVE it (a pending row covered by the unique
    // index), so a second press, in this process or another, can never send the same stage.
    const { core, reservationId } = await balancesRepository.withTransaction(async () => {
      await balancesRepository.lockState(orgId, bookingId);
      const fresh = await balancesRepository.findCore(orgId, bookingId, today);
      if (!fresh) throw new AppError(BALANCE_ERRORS.notFound, 404);
      const paid = paidStateOf({ totalPence: fresh.totalPence, paidPence: fresh.paidPence, legacyTick: fresh.legacyTick });
      if (!paid.owing) throw new AppError(BALANCE_ERRORS.noReminderNow, 409);
      await balanceRemindersRepository.releaseAbandoned(orgId, bookingId, new Date(now.getTime() - PENDING_ABANDONED_AFTER_MS));
      const held = await balanceRemindersRepository.countHeldInCycle(orgId, bookingId, fresh.cycle);
      if (nextStageOf(held) !== stage) throw new AppError(BALANCE_ERRORS.staleStage, 409);
      const id = await balanceRemindersRepository.reserve({
        orgId, bookingId, clientId: fresh.clientId, stage, cycle: fresh.cycle, batchId: opts.batchId,
        amountPence: paid.stillToPayPence, dueDate: fresh.effectiveDue, userId: scope.userId, userName: opts.userName,
      });
      if (!id) throw new AppError(BALANCE_ERRORS.staleStage, 409);
      return { core: fresh, reservationId: id };
    });
    const paid = paidStateOf({ totalPence: core.totalPence, paidPence: core.paidPence, legacyTick: core.legacyTick });
    let outcome: SendOutcome;
    try {
      outcome = await customerMessagingBalanceSendService.send({
        scope,
        purpose: STAGE_PURPOSE[stage],
        clientId: core.clientId,
        facts: factsFor(core, paid.stillToPayPence),
        ...(opts.channel ? { channel: opts.channel } : {}),
        allowHandOver: opts.allowHandOver,
      });
    } catch (err) {
      // The press failed before any outcome: free the stage again, then report the failure.
      await balanceRemindersRepository.settle(orgId, reservationId, { channel: "whatsapp", status: "not_sent", reason: "send_failed" });
      throw err;
    }
    await balanceRemindersRepository.settle(orgId, reservationId, {
      channel: outcome.status === "fallback" ? "wa_link" : outcome.channel,
      status: outcome.status,
      reason: outcome.status === "not_sent" ? outcome.reason : null,
    });
    if (!opts.batchId) {
      activityLogService.recordEntity(scope, "balance.reminder_sent", { type: "booking", id: bookingId, label: clientName(core) }, {
        summary: `Balance reminder ${stage === 3 ? "(final)" : stage} ${outcome.status === "not_sent" ? "not sent" : "sent"}`,
        metadata: { stage, outcome: outcome.status, channel: outcome.channel },
      });
    }
    return { outcome, core };
  },

  /** The "New due date" message after staff moved the date and ticked "tell the client". Not a stage: nothing moves. */
  async sendNewDate(scope: Scope, core: CoreRow, channel: "whatsapp" | "sms" | undefined): Promise<SendOutcome> {
    const paid = paidStateOf({ totalPence: core.totalPence, paidPence: core.paidPence, legacyTick: core.legacyTick });
    return customerMessagingBalanceSendService.send({
      scope,
      purpose: "balance_new_date",
      clientId: core.clientId,
      facts: factsFor(core, paid.stillToPayPence),
      ...(channel ? { channel } : {}),
      allowHandOver: true,
    });
  },

  /**
   * "Send the next reminder to every overdue client". Re-reads the whole eligible set; 409 when its size is not the
   * `expectedCount` the confirm step showed. Capped at 200, one at a time, one bulk per agency per minute. Never hands
   * a wa.me link over: a customer who cannot be reached is reported not sent and keeps their stage.
   */
  async bulk(scope: Scope, input: BulkRemindersInput, now: Date = new Date()): Promise<BulkRemindersResult> {
    const access = await resolveAccessFor(scope, input.branchId);
    const today = ukDateString(now);
    const eligible = await balancesRepository.listBulkEligible(access, today, BALANCE_LIMITS.bulkCap);
    if (eligible.total !== input.expectedCount) throw new AppError(BALANCE_ERRORS.bulkChanged, 409);
    const guardKey = `bulk:${access.orgId}`;
    bulkGuard.assert(guardKey, BALANCE_ERRORS.bulkTooSoon);
    const batchId = randomUUID();
    const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
    const gate = createGate(1);
    const results: BulkReminderResult[] = [];
    for (const row of eligible.rows) {
      const stage = nextStageOf(row.sentInCycle);
      if (!stage) continue;
      const result = await gate(async (): Promise<BulkReminderResult> => {
        try {
          const done = await balanceRemindersService.sendOne(scope, row.bookingId, stage, { batchId, allowHandOver: false, userName }, now);
          return { bookingId: row.bookingId, clientName: clientName(row), stage, outcome: done.outcome };
        } catch (err) {
          // A booking that changed under us (paid, already reminded) or any other failure: reported, never fatal. Only a
          // booking or client that is no longer there reads as client_not_found.
          const reason = err instanceof AppError && err.statusCode === 404 ? "client_not_found" : "send_failed";
          return { bookingId: row.bookingId, clientName: clientName(row), stage, outcome: notSent("whatsapp", reason) };
        }
      });
      results.push(result);
    }
    const sent = results.filter((r) => r.outcome.status === "sent").length;
    if (sent > 0) bulkGuard.record(guardKey);
    activityLogService.recordEntity(scope, "balance.reminders_bulk", { type: "organization", id: access.orgId }, {
      summary: `Sent ${sent} of ${results.length} balance reminders`,
      metadata: { batchId, sent, notSent: results.length - sent },
    });
    // More than the cap are eligible: the rest wait for the next press (`remaining`).
    return { batchId, sent, notSent: results.length - sent, remaining: Math.max(0, eligible.total - eligible.rows.length), results };
  },
};
