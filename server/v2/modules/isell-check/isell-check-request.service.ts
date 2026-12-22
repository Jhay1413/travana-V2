import { normaliseHaysRef } from "@shared/booking-refs";
import { ISELL_ERROR_CODES, ISELL_LIMITS, type IsellCheckRequestResult } from "@shared/isell-check/isell-check.contract";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { assertBookingReadable } from "../booking/booking-access";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { pokeIsellReader } from "../isell-reader/isell-reader.worker";
import { isellCheckRequestRepository } from "./isell-check-request.repository";
import { isellCheckRepository } from "./isell-check.repository";

const COOLDOWN_MS = ISELL_LIMITS.manualCooldownMinutes * 60_000;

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
};
