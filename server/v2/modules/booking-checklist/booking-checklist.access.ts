import type { Scope } from "../../utils/scope";
import { AppError } from "../../utils/error-handler";
import { assertBookingWritable } from "../booking/booking-access";

/**
 * THE rule for who may change a booking's checklist (ticks, who travels, its documents). Owner assumption: any staff
 * role that can already edit the client's booking may (agents and homeworkers included); social_media_manager is
 * read-only. Change the rule here and nowhere else.
 */
export async function assertCanEditChecklist(scope: Scope, bookingId: string): Promise<void> {
  if (scope.orgRole === "social_media_manager") throw new AppError("You do not have permission to modify clients", 403);
  await assertBookingWritable(bookingId, scope);
}

/** The same rule as a yes/no, for the `canEdit` flag on each card. */
export async function canEditChecklist(scope: Scope, bookingId: string): Promise<boolean> {
  try {
    await assertCanEditChecklist(scope, bookingId);
    return true;
  } catch (err) {
    if (err instanceof AppError && (err.statusCode === 403 || err.statusCode === 404)) return false;
    throw err;
  }
}
