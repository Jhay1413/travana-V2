import type { BillingMode, BillingStatus } from "./billing-account.contract";

/**
 * The owner-only billing lock: set on a Stripe-managed agency after the last payment retry fails (unpaid / ended) or
 * while the plan is paused. Staff get 403 with this code on every staff route; the owner (org_admin) can still reach
 * Billing so they can pay, resume or choose a plan. Data is never touched. Separate from ORG_SUSPENDED (Super Admin's
 * switch) and from account standing (one person's suspension).
 */
export const BILLING_LOCKED_CODE = "BILLING_LOCKED";

/** What the 403 carries so the client can word the lock screen without another call (which a non-owner could not make). */
export interface BillingLockedDetail {
  status: BillingStatus;
  /** ISO date a paused plan restarts; null otherwise. */
  pausedUntil: string | null;
  /** The caller is an owner (org_admin): they get the Billing button. */
  owner: boolean;
}

export interface BillingLockedBody {
  message: string;
  code: typeof BILLING_LOCKED_CODE;
  billing: BillingLockedDetail;
}

/** GET /api/v2/billing/status: the cheap, database-only read the app shell uses for the past-due banner (no Stripe call). */
export interface BillingStatusLight {
  billingMode: BillingMode;
  status: BillingStatus;
  locked: boolean;
  pausedUntil: string | null;
}
