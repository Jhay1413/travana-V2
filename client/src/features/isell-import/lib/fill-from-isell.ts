import { isValidHaysRef } from "@shared/booking-refs";
import { ISELL_IMPORT_MESSAGES, type IsellImportCode } from "@shared/isell-import/isell-import.contract";
import { requestErrorCode, requestErrorMessage } from "@/lib/request-error";
import type { IsellImportAvailability, IsellImportPreview } from "../types";

// Pure helpers behind the "Fill from iSell" button (no React, no network).

export type FillButtonState = { show: false } | { show: true; disabled: boolean; reason: string | null };

/**
 * The button is hidden while the answer is loading, when the agency's iSell is off (or the role may not use it), and otherwise
 * shown: disabled with the reason when iSell is not ready, or until the typed HAY looks valid.
 */
export function fillButtonState(availability: IsellImportAvailability | undefined, haysRef: string, busy: boolean): FillButtonState {
  if (!availability || !availability.visible) return { show: false };
  if (availability.block) return { show: true, disabled: true, reason: availability.block.message };
  if (busy) return { show: true, disabled: true, reason: null };
  if (!isValidHaysRef(haysRef)) return { show: true, disabled: true, reason: "Type the HAYS Ref (HAY- and 7 or 8 numbers) first." };
  return { show: true, disabled: false, reason: null };
}

/** What to tell staff when the read failed: the server's message (it is one of the import messages), else a plain fallback. */
export function previewFailureMessage(err: unknown): string {
  const code = requestErrorCode(err);
  if (code && code in ISELL_IMPORT_MESSAGES) return ISELL_IMPORT_MESSAGES[code as IsellImportCode];
  return requestErrorMessage(err, ISELL_IMPORT_MESSAGES.ISELL_READ_FAILED);
}

/** "Filled from iSell · 2 things to check". */
export function fillSummaryLine(thingsToCheck: number): string {
  if (thingsToCheck === 0) return "Filled from iSell · nothing to check";
  return `Filled from iSell · ${thingsToCheck} ${thingsToCheck === 1 ? "thing" : "things"} to check`;
}

/** The warning when the HAY is already a booking in this agency: a link only when the caller may open it. */
export function alreadyInTravanaNotice(found: IsellImportPreview["alreadyInTravana"]): { text: string; bookingId: string | null } | null {
  if (!found) return null;
  if (found.bookingId) return { text: "This HAY is already in Travana.", bookingId: found.bookingId };
  return { text: found.shopName ? `Already in Travana (${found.shopName})` : "Already in Travana", bookingId: null };
}
