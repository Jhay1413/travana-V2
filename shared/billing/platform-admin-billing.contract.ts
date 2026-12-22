import { z } from "zod";
import type { BillingInterval, BillingMode, BillingStatus } from "./billing-account.contract";

/**
 * The Super Admin's billing panel for one agency (GET/POST /api/v2/platform-admin/organizations/:id/billing...).
 * JSON shapes: dates are ISO strings, money is whole pence. Never carries a Stripe key or any secret.
 */

/** Which Stripe account the server is pointed at, worked out on the server from the key's prefix (null = unknown / no key). */
export type StripeAccountMode = "test" | "live";

/** The most one grant may add: £1,000. */
export const MAX_CREDIT_GRANT_POUNDS = 1000;

export interface PlatformBillingInvoice {
  id: string;
  number: string | null;
  status: string;
  issuedAt: string | null;
  paidAt: string | null;
  totalCents: number;
  currency: string;
  attemptCount: number;
  hostedInvoiceUrl: string | null;
}

export interface PlatformOrgBilling {
  /** False when the server has no Stripe key. */
  configured: boolean;
  stripeAccountMode: StripeAccountMode | null;
  billingMode: BillingMode;
  status: BillingStatus;
  planCode: string | null;
  interval: BillingInterval | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  /** Set while paused: when it restarts. */
  pausedUntil: string | null;
  /** Owner-only access lock is on (agents are refused with BILLING_LOCKED). */
  locked: boolean;
  lockedAt: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  /** Stripe Dashboard pages (test or live), built on the server; null when there is no id or the mode is unknown. */
  stripeCustomerUrl: string | null;
  stripeSubscriptionUrl: string | null;
  lastSyncedAt: string | null;
  /** A subscription that is not over: the mode cannot go back to manual and the plan is changed in Stripe. */
  hasLiveSubscription: boolean;
  /** The newest invoices from our local mirror. */
  invoices: PlatformBillingInvoice[];
}

export const platformBillingModeBodySchema = z.object({
  mode: z.enum(["manual", "stripe"]),
});
export type PlatformBillingModeInput = z.infer<typeof platformBillingModeBodySchema>;

/** Amount in pounds (at most two decimals), a reason for the audit trail, and a client-made id so a retry never credits twice. */
export const platformCreditBodySchema = z.object({
  amountPounds: z
    .number()
    .positive("Enter an amount above £0")
    .max(MAX_CREDIT_GRANT_POUNDS, `A single credit can be at most £${MAX_CREDIT_GRANT_POUNDS}`)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use pounds and pence only"),
  reason: z.string().trim().min(3, "Give a reason").max(200),
  requestId: z.string().uuid(),
});
export type PlatformCreditInput = z.infer<typeof platformCreditBodySchema>;

export interface PlatformBillingModeResult {
  billingMode: BillingMode;
  /** False when the agency was already in the requested mode. */
  changed: boolean;
}

export interface PlatformResyncResult {
  status: BillingStatus;
  planCode: string | null;
  locked: boolean;
  /** The lock was switched on or off by this sync. */
  lockChanged: boolean;
}

export interface PlatformCreditResult {
  creditedCents: number;
  /** The agency's credit balance after the grant, in pence; null when Stripe could not be asked. */
  balanceCents: number | null;
}
