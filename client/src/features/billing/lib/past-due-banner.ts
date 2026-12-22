import type { BillingStatusLight } from "@shared/billing/billing-lock.contract";

/**
 * The app-wide banner appears only while Stripe is retrying a payment for an agency that pays through Stripe and is not
 * locked yet (once locked, the lock screen takes over). Manual-mode agencies are never charged here, so never see it.
 */
export function showPastDueBanner(status: BillingStatusLight | undefined): boolean {
  return status !== undefined && status.billingMode === "stripe" && status.status === "past_due" && !status.locked;
}
