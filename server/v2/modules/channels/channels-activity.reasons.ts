import { SKIP_REASON_TEXT } from "../customer-messaging/customer-messaging.reasons";
import type { SkipReason } from "../customer-messaging/customer-messaging.types";

// Which stored skip reasons are a genuine "not sent" on the Integrations page's Recent activity. A skip the agency or the
// customer chose (quiet hours, switched off, opted out, a duplicate ...) is not a failure and is left out of the list.
// Every SkipReason must be named here (the type forces it); the test also checks the map against SKIP_REASON_TEXT.

/** true = the message should have gone and did not (a problem to look at); false = an intentional or expected skip. */
export const SKIP_REASON_IS_FAILURE: Record<SkipReason, boolean> = {
  // Failures: the agency's setup or the provider stopped a message that should have gone.
  send_failed: true,
  not_connected: true,
  needs_reconnect: true,
  no_channel: true,
  no_template: true,
  no_credit: true,
  not_configured: true,
  no_public_url: true,
  log_unavailable: true,
  settings_unavailable: true,
  // Not failures: deliberate or expected skips.
  org_suspended: false,
  no_phone: false,
  opted_out: false,
  duplicate: false,
  homeworker: false,
  switched_off: false,
  fully_paid: false,
  client_not_found: false,
  capped: false,
  no_quote_link: false,
  staff_fallback: false,
  no_contact: false,
  held_quiet_hours: false,
};

/** The reason codes that count as a failure. A code that is not listed (a new or unknown one) is NOT a failure. */
export const FAILED_SKIP_REASONS: readonly string[] = (Object.keys(SKIP_REASON_TEXT) as SkipReason[]).filter((r) => SKIP_REASON_IS_FAILURE[r]);
