import { normaliseHaysRef } from "@shared/booking-refs";
import { requestErrorMessage } from "@/lib/request-error";
import type { IsellImportAvailability } from "../types";

export interface QueueIsellCheckDeps {
  /** "Check iSell now" for one booking (the existing request); resolves when it was queued. */
  request: (bookingId: string) => Promise<unknown>;
  /** A quiet message for staff when the check could not be queued. */
  tell: (message: string) => void;
}

/**
 * After a booking with a HAY is saved: queue the iSell check, so the reader adds the receipts as payments. Does nothing (and says
 * nothing) when the booking has no valid HAY or the agency's iSell is off or not ready. A refusal (a check was asked a moment ago,
 * the booking is not live...) never fails the save: it is only mentioned in a message.
 */
export async function queueIsellCheckAfterSave(
  availability: IsellImportAvailability | undefined,
  bookingId: string | null | undefined,
  haysRef: string | null | undefined,
  deps: QueueIsellCheckDeps,
): Promise<"queued" | "skipped" | "refused"> {
  if (!bookingId || !normaliseHaysRef(haysRef ?? "")) return "skipped";
  if (!availability?.visible || availability.block) return "skipped";
  try {
    await deps.request(bookingId);
    return "queued";
  } catch (err) {
    deps.tell(requestErrorMessage(err, "The iSell check could not be queued. Use Check iSell now on the booking."));
    return "refused";
  }
}
