import { normaliseHaysRef } from "@shared/booking-refs";
import { ISELL_ERROR_CODES, ISELL_LIMITS, type IsellCheckAllResult, type IsellCheckRequestResult } from "@shared/isell-check/isell-check.contract";
import { withDbTransaction } from "../../config/database";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { balancesService } from "../balances/balances.service";
import { assertBookingReadable } from "../booking/booking-access";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { pokeIsellReader } from "../isell-reader/isell-reader.worker";
import { usageAllowanceService } from "../usage/usage-allowance.service";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckRepository } from "./isell-check.repository";

const COOLDOWN_MS = ISELL_LIMITS.manualCooldownMinutes * 60_000;

interface BookingRef {
  bookingId: string;
  haysRef: string;
}

/**
 * "Check iSell now": a staff member asks Travana's own iSell reader to check one booking right away. Same read access as the
 * booking's iSell panel (billing-locked agencies never get this far: the staff auth chain refuses them first).
 *
 * Rules, in order: the booking is live and carries a canonical HAY reference; the agency's reader is ready (a login saved and
 * passed Test login, the trading name confirmed, not paused, plan has the feature); the booking was not requested by hand in
 * the last 10 minutes (read from the requests table, so it holds across servers and restarts). The request is one "manual" row
 * per booking per London day, reopened if pressed again. The worker is poked at once and otherwise picks it up at its next
 * 2-minute tick; the next check fulfils it.
 */
export const isellCheckRequestService = {
  async requestNow(scope: Scope, bookingId: string, now: Date = new Date()): Promise<IsellCheckRequestResult> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const orgId = scope.orgId;
    await assertBookingReadable(bookingId, scope);

    const [match] = await isellCheckRepository.findLiveInOrg(orgId, [bookingId]);
    if (!match) throw new AppError("This booking can't be checked: it is lost, cancelled or a test booking.", 409, true, ISELL_ERROR_CODES.notCheckable, { reason: "not_live" });
    if (normaliseHaysRef(match.haysRef) !== match.haysRef) {
      throw new AppError("Add a valid HAY reference to this booking before checking it in iSell.", 409, true, ISELL_ERROR_CODES.notCheckable, { reason: "no_hays_ref" });
    }

    // No login saved, awaiting confirmation, paused, off, or a plan without the feature: say why and stop.
    const { block } = await isellSettingsService.requestState(orgId);
    if (block) throw new AppError(block.message, 409, true, block.code);

    const last = await isellCheckRequestRepository.latestManualRequestAt(bookingId);
    if (last && now.getTime() - last.getTime() < COOLDOWN_MS) {
      const retryAfter = Math.max(1, Math.ceil((COOLDOWN_MS - (now.getTime() - last.getTime())) / 1000));
      throw new AppError(`This booking was checked a moment ago. Try again in ${Math.ceil(retryAfter / 60)} min.`, 409, true, ISELL_ERROR_CODES.recentlyRequested, { retryAfter });
    }

    const row = await isellCheckRequestRepository.upsertManual({ orgId, bookingId, haysRef: match.haysRef, todayYmd: ukDateString(now), now, dispatchStatus: "reader" });
    // The reader works the request within about 2 minutes (at once when the worker is running in this server).
    pokeIsellReader();

    activityLogService.recordEntity(
      scope,
      "isell.check.requested",
      { type: "booking", id: bookingId, label: match.haysRef },
      { summary: "Requested an iSell check", metadata: { dispatchStatus: "reader" } },
    );

    return { requestedAt: row.createdAt.toISOString(), dispatched: false, dispatchStatus: "reader" };
  },

  /**
   * "Check unpaid in iSell": the bulk of requestNow for every owing booking the caller can see (Balances scope and owing rule,
   * the list's filters ignored). The agency's iSell state is checked once. Skipped, not failed: bookings without a valid HAY
   * reference, not live, already checked today (London day), requested by hand in the last 10 minutes, or still waiting to be
   * read. Of the rest, one press queues at most bulkMaxPerPress and the agency at most its daily limit a London day
   * (the plan's isellDaily figure; neither applies to an agency the Super Admin made unlimited), soonest balance due first: the order the Balances read
   * returns (due date, then booking id). `dryRun` counts only.
   */
  async requestAllUnpaid(scope: Scope, opts: { dryRun: boolean }, now: Date = new Date()): Promise<IsellCheckAllResult> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const orgId = scope.orgId;

    const { block } = await isellSettingsService.requestState(orgId);
    if (block) throw new AppError(block.message, 409, true, block.code);

    if (opts.dryRun) return (await planBulk(scope, orgId, now)).result;

    // Counted and written in one transaction under an agency lock, so two presses together cannot pass the daily limit.
    const { result, toQueue } = await withDbTransaction(async () => {
      await isellCheckRequestRepository.lockBulkPress(orgId);
      const planned = await planBulk(scope, orgId, now);
      if (planned.result.dailyLimitReached) {
        const { dailyLimit, usedToday } = planned.result;
        throw new AppError(
          dailyLimit === 0 ? "Your plan includes no iSell checks a day." : `Today's limit of ${dailyLimit} checks is used up. Try again tomorrow.`,
          409,
          true,
          ISELL_ERROR_CODES.dailyLimit,
          { dailyLimit, usedToday },
        );
      }
      if (planned.toQueue.length > 0) await isellCheckRequestRepository.upsertManualMany(orgId, planned.toQueue, ukDateString(now), now);
      return planned;
    });
    if (toQueue.length === 0) return result;
    pokeIsellReader();

    const { queued, leftForLater, total, skipped, estimatedMinutes } = result;
    activityLogService.recordEntity(
      scope,
      "isell.check.requested",
      { type: "organisation", id: orgId, label: "unpaid bookings" },
      {
        summary: `Requested iSell checks for ${queued} unpaid bookings`,
        metadata: { queued, leftForLater, total, ...skipped, estimatedMinutes },
      },
    );
    return result;
  },
};

/** What one press would do right now: which bookings are queued and every count the confirm dialog shows. */
async function planBulk(scope: Scope, orgId: string, now: Date): Promise<{ result: IsellCheckAllResult; toQueue: BookingRef[] }> {
  const owing = await balancesService.listOwingForIsell(scope, now);
  const skipped = { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0, alreadyWaiting: 0 };
  const valid: BookingRef[] = [];
  for (const b of owing) {
    if (!b.isLive) skipped.notLive += 1;
    else if (normaliseHaysRef(b.haysRef) !== b.haysRef) skipped.noHaysRef += 1;
    else valid.push({ bookingId: b.bookingId, haysRef: b.haysRef });
  }

  const todayYmd = ukDateString(now);
  const ids = valid.map((b) => b.bookingId);
  const [checkedToday, recent, waiting] = ids.length
    ? await Promise.all([
        isellCheckRequestRepository.checkedTodayBookingIds(ids, todayYmd),
        isellCheckRequestRepository.recentManualRequestBookingIds(ids, new Date(now.getTime() - COOLDOWN_MS)),
        isellCheckRequestRepository.openRequestBookingIds(ids),
      ])
    : [new Set<string>(), new Set<string>(), new Set<string>()];
  const eligible: BookingRef[] = [];
  for (const b of valid) {
    if (checkedToday.has(b.bookingId)) skipped.checkedToday += 1;
    else if (recent.has(b.bookingId)) skipped.recentlyRequested += 1;
    else if (waiting.has(b.bookingId)) skipped.alreadyWaiting += 1;
    else eligible.push(b);
  }

  const [dailyLimit, usedToday] = await Promise.all([
    usageAllowanceService.getIsellDailyLimit(orgId),
    isellCheckRequestRepository.countRequestedOnDay(orgId, todayYmd),
  ]);
  // No daily limit means the Super Admin made the agency unlimited: the per-press cap goes too.
  const maxPerPress = dailyLimit === null ? null : ISELL_LIMITS.bulkMaxPerPress;
  const room = dailyLimit === null ? eligible.length : Math.max(0, dailyLimit - usedToday);
  const toQueue = eligible.slice(0, Math.min(room, maxPerPress ?? eligible.length));

  return {
    toQueue,
    result: {
      queued: toQueue.length,
      leftForLater: eligible.length - toQueue.length,
      skipped,
      total: owing.length,
      estimatedMinutes: Math.ceil(toQueue.length / ISELL_LIMITS.readerBookingsPerRun) * ISELL_LIMITS.readerRunMinutes,
      maxPerPress,
      dailyLimit,
      usedToday,
      dailyLimitReached: room === 0 && eligible.length > 0,
    },
  };
}
