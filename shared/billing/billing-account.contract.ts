/**
 * Billing account vocabulary shared by the schema, the server and (later) the Billing page.
 * `manual` = managed by Travana (no charges); `stripe` = subscription paid through Stripe.
 */

export const BILLING_MODES = ["manual", "stripe"] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

/** `none` = never subscribed. The rest mirror Stripe's subscription statuses (plus `paused`, derived from pause_collection). */
export const BILLING_STATUSES = ["none", "trialing", "active", "past_due", "paused", "canceled", "unpaid", "incomplete"] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

/** Outcome of one received Stripe event. */
export const WEBHOOK_EVENT_STATUSES = ["received", "processed", "ignored", "failed"] as const;
export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];
