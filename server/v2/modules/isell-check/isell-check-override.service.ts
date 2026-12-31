// "Update from iSell": makes a booking's price, commission and balance due date equal to the latest iSell check. Figures come
// only from the stored check. Everything happens in one transaction under the booking's money lock. Payments, wallet credit
// and reminders are not touched and the client is not messaged.

import { ISELL_ERROR_CODES, type IsellOverrideResult } from "@shared/isell-check/isell-check.contract";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { penceToDecimal, toPence } from "../balances/balances.math";
import { balancesRepository } from "../balances/balances.repository";
import { assertBookingWritable } from "../booking/booking-access";
import { bookingService } from "../booking/booking.service";
import { refreshBookingPricePerPerson } from "../quote/quote-price-per-person.service";
import { OVERRIDE_REASONS, commissionPence, planOverride, totalExUpsellsPence } from "./isell-check.override";
import { isellCheckRepository } from "./isell-check.repository";
import { isellCheckService } from "./isell-check.service";

const STALE_MESSAGE = "iSell has been checked again since. Look at the new figures and try again.";
const DUE_REASON = "Updated from iSell";

const refused = (message: string): AppError => new AppError(message, 409, true, ISELL_ERROR_CODES.overrideRefused);
const optionalPence = (value: string | null): number | null => (value === null ? null : toPence(value));

export const isellCheckOverrideService = {
  async apply(scope: Scope, bookingId: string, checkId: string, now: Date = new Date()): Promise<IsellOverrideResult> {
    const orgId = scope.orgId;
    if (!orgId) throw new AppError("Select an organisation first", 403);
    if (scope.orgRole === "social_media_manager") throw new AppError("You do not have permission to edit bookings", 403);
    await assertBookingWritable(bookingId, scope);
    const today = ukDateString(now);
    // The booking must be this agency's before a money-lock row is made for it.
    if (!(await balancesRepository.findCore(orgId, bookingId, today))) throw new AppError("Booking not found", 404);

    const notice = await isellCheckRepository.inTransaction(async (): Promise<string | null> => {
      await balancesRepository.lockState(orgId, bookingId);
      const latest = await isellCheckRepository.latestForBooking(orgId, bookingId);
      if (!latest || latest.id !== checkId) throw new AppError(STALE_MESSAGE, 409, true, ISELL_ERROR_CODES.overrideStale);
      const current = await isellCheckService.currentFigures(orgId, bookingId, today);
      if (!current.isLive) throw refused(OVERRIDE_REASONS.not_live);
      const plan = planOverride(
        {
          totalCostPence: optionalPence(latest.isellTotalCost),
          grossTotalPence: optionalPence(latest.grossTotalPrice),
          profitPence: optionalPence(latest.isellProfit),
          paymentDueDate: latest.paymentDueDate,
        },
        current,
      );
      if (plan.kind === "blocked") throw refused(OVERRIDE_REASONS[plan.block]);
      if (!plan.changed) throw refused(OVERRIDE_REASONS.matches);

      // The ordinary booking update (referral commission and the rest follow). It joins this transaction; all it does is
      // database work (the activity log waits for the commit), so nothing escapes if something later fails.
      await bookingService.updateBooking(
        bookingId,
        {
          sales_price: penceToDecimal(plan.salesPence),
          package_commission: penceToDecimal(plan.packageCommissionPence),
          discounts: "0.00",
          service_charge: "0.00",
        },
        scope,
      );
      // updateBooking leaves extras out of price per person when no extras are sent: work it out again with them.
      await refreshBookingPricePerPerson(bookingId);

      if (plan.newDueDate) {
        const userName = scope.userId ? await balancesRepository.findUserName(scope.userId) : null;
        // Not moveDueDate: the staff limits (2 weeks before travel, not in the past) do not apply, iSell is the truth.
        await balancesRepository.setDueOverride(orgId, bookingId, plan.newDueDate, false, scope.userId);
        await balancesRepository.insertDueChange({
          orgId,
          bookingId,
          fromDate: current.dueDate,
          toDate: plan.newDueDate,
          reason: DUE_REASON,
          restartedReminders: false,
          clientTold: false,
          clientToldStatus: null,
          userId: scope.userId,
          userName,
        });
      }

      activityLogService.recordEntity(
        scope,
        "isell.booking.updated",
        { type: "booking", id: bookingId, label: latest.haysRef },
        {
          summary: `Updated booking ${latest.haysRef} from iSell`,
          metadata: {
            before: {
              totalPence: totalExUpsellsPence(current),
              commissionPence: commissionPence(current),
              salesPence: current.salesPence,
              discountPence: current.discountPence,
              serviceChargePence: current.serviceChargePence,
              dueDate: current.dueDate,
            },
            after: {
              totalPence: plan.totalPence,
              commissionPence: plan.commissionPence,
              salesPence: plan.salesPence,
              discountPence: 0,
              serviceChargePence: 0,
              dueDate: plan.newDueDate ?? current.dueDate,
            },
            checkId,
          },
        },
      );
      return plan.dueDateNote;
    });

    return { ...(await isellCheckService.forBooking(scope, bookingId, now)), notice };
  },
};
