// Travana's own iSell reader: the typed error taxonomy and the result of reading one booking. Shared by the reader module,
// the credentials service and (later) the worker. Money is whole pence, dates are ISO (YYYY-MM-DD). Nothing here carries a
// card number, expiry, auth code or a person's name.

import type { IsellPauseReason } from "./isell-settings.contract";

export const ISELL_READER_ERROR_CODES = [
  "bad_login",
  "needs_mfa",
  "captcha",
  "locked",
  "wrong_agency",
  "site_changed",
  "not_found",
  "wrong_booking",
  "ambiguous_search",
  // iSell answered "Access Blocked": this login may not open that booking (another branch or agency). Only this booking fails.
  "no_access",
  "network",
  "timeout",
  "http_5xx",
  "rate_limited",
  "no_credentials",
  // The saved login cannot be decrypted (key changed, data damaged): the owner must enter it again.
  "credentials_unreadable",
  // The agency's trading name is not confirmed by a Super Admin yet: nothing is read, nothing is paused.
  "awaiting_confirmation",
] as const;
export type IsellReaderErrorCode = (typeof ISELL_READER_ERROR_CODES)[number];

/** What the worker does with each error. */
export type IsellReaderErrorAction = "pause" | "fail_job" | "retry" | "back_off";

export const ISELL_READER_ERROR_ACTIONS: Record<IsellReaderErrorCode, IsellReaderErrorAction> = {
  bad_login: "pause",
  needs_mfa: "pause",
  captcha: "pause",
  locked: "pause",
  wrong_agency: "pause",
  site_changed: "pause",
  no_credentials: "pause",
  credentials_unreadable: "pause",
  awaiting_confirmation: "back_off",
  not_found: "fail_job",
  wrong_booking: "fail_job",
  ambiguous_search: "fail_job",
  no_access: "fail_job",
  network: "retry",
  timeout: "retry",
  http_5xx: "retry",
  rate_limited: "back_off",
};

/** The pause reason an error leads to, or null when it does not pause the agency. */
export function pauseReasonForReaderError(code: IsellReaderErrorCode): IsellPauseReason | null {
  switch (code) {
    case "bad_login":
    case "needs_mfa":
    case "captcha":
    case "locked":
    case "wrong_agency":
    case "site_changed":
      return code;
    // Same cure as a refused login: the owner enters the login again.
    case "credentials_unreadable":
      return "bad_login";
    default:
      return null;
  }
}

export const ISELL_READER_LIMITS = {
  /** Test login: attempts per agency per window. */
  testLoginMax: 3,
  testLoginWindowMinutes: 15,
  requestTimeoutMs: 20_000,
  usernameMax: 200,
  passwordMax: 50,
} as const;

export interface IsellReaderReceipt {
  /** The "ID" column of the receipts page. (The free-text Reference column is deliberately not read into data.) */
  id: string;
  date: string;
  method: string;
  /**
   * Whole pence. Normally positive; a negative amount (a leading minus or brackets on the page) is returned as negative pence
   * and must be routed to a flag, never to a payment.
   */
  totalPence: number;
  cardFeePence: number;
  unapportionedPence: number;
}

export interface IsellReaderRefund {
  id: string | null;
  date: string | null;
  method: string | null;
  amountPence: number | null;
}

/** What one successful read of a booking returns. */
export interface IsellBookingRead {
  haysRef: string;
  isellBookingId: string;
  /** London day, YYYY-MM-DD. */
  bookedOn: string;
  departureDate: string;
  bookingStatus: string;
  dueDate: string | null;
  balanceDuePence: number;
  tradingName: string;
  receipts: IsellReaderReceipt[];
  refunds: IsellReaderRefund[];
  /** The Overview tab's "Total Cost" and "Profit" in pence; null or absent when the Overview could not be read. */
  totalCostPence?: number | null;
  profitPence?: number | null;
}
