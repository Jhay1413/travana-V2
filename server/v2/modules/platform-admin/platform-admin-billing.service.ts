import type { BillingMode } from "@shared/billing/billing-account.contract";
import type {
  PlatformBillingModeResult,
  PlatformCreditInput,
  PlatformCreditResult,
  PlatformOrgBilling,
  PlatformResyncResult,
  StripeAccountMode,
} from "@shared/billing/platform-admin-billing.contract";
import type { OrgBillingAccount } from "@shared/schema";
import { getStripeAccountMode, isBillingConfigured } from "../../config/stripe";
import { AppError } from "../../utils/error-handler";
import type { RequestActor } from "../../utils/request-actor";
import { billingRepository } from "../billing/billing.repository";
import { billingInvoiceRepository } from "../billing/billing-invoice.repository";
import { billingLockService } from "../billing/billing-lock.service";
import { billingIdempotencyKey } from "../billing/billing-plan-change";
import { billingReconcileService } from "../billing/billing-reconcile.service";
import { hasLiveSubscription } from "../billing/billing-sync.service";
import { billingNotConfigured, getBillingGateway } from "../billing/stripe/billing-gateway";
import { platformAdminAuditRepository } from "./platform-admin-audit.repository";

/** How many of the newest invoices the panel lists. */
export const PANEL_INVOICE_LIMIT = 10;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

async function recordAudit(actor: RequestActor, action: string, targetOrgId: string, metadata: Record<string, unknown>): Promise<void> {
  try {
    await platformAdminAuditRepository.create({
      actorUserId: actor.userId,
      action,
      targetOrgId,
      targetUserId: null,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  } catch (err) {
    // The change already happened; do not undo it over an audit-write failure (same as the other admin actions).
    console.error("[platform-admin] audit write failed:", err);
  }
}

/** A Stripe Dashboard page for an object id, in the test or live dashboard; null when we cannot tell which. */
export function stripeDashboardUrl(mode: StripeAccountMode | null, kind: "customers" | "subscriptions", id: string | null): string | null {
  if (!id || !mode) return null;
  return `https://dashboard.stripe.com/${mode === "test" ? "test/" : ""}${kind}/${encodeURIComponent(id)}`;
}

async function requireOrg(orgId: string): Promise<void> {
  if (!(await billingRepository.findOrganizationProfile(orgId))) throw new AppError("Organization not found", 404);
}

function toPanel(account: OrgBillingAccount, invoices: Awaited<ReturnType<typeof billingInvoiceRepository.listRecentByOrg>>): PlatformOrgBilling {
  const mode = getStripeAccountMode();
  return {
    configured: isBillingConfigured(),
    stripeAccountMode: mode,
    billingMode: account.billingMode,
    status: account.status,
    planCode: account.planCode,
    interval: account.interval,
    currentPeriodEnd: iso(account.currentPeriodEnd),
    cancelAtPeriodEnd: account.cancelAtPeriodEnd,
    canceledAt: iso(account.canceledAt),
    pausedUntil: account.status === "paused" ? iso(account.pauseResumesAt) : null,
    locked: account.lockedAt !== null,
    lockedAt: iso(account.lockedAt),
    stripeCustomerId: account.stripeCustomerId,
    stripeSubscriptionId: account.stripeSubscriptionId,
    stripeCustomerUrl: stripeDashboardUrl(mode, "customers", account.stripeCustomerId),
    stripeSubscriptionUrl: stripeDashboardUrl(mode, "subscriptions", account.stripeSubscriptionId),
    lastSyncedAt: iso(account.lastSyncedAt),
    hasLiveSubscription: hasLiveSubscription(account),
    invoices: invoices.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      issuedAt: iso(i.issuedAt),
      paidAt: iso(i.paidAt),
      totalCents: i.totalCents,
      currency: i.currency,
      attemptCount: i.attemptCount,
      hostedInvoiceUrl: i.hostedInvoiceUrl,
    })),
  };
}

export const platformAdminBillingService = {
  /** Everything the panel shows, from our own tables (no Stripe call). */
  async get(orgId: string): Promise<PlatformOrgBilling> {
    await requireOrg(orgId);
    const account = await billingRepository.getOrCreate(orgId);
    return toPanel(account, await billingInvoiceRepository.listRecentByOrg(orgId, PANEL_INVOICE_LIMIT));
  },

  /**
   * Moves an agency between "managed by Travana" (manual) and "pays through Stripe". Switching to Stripe charges
   * nothing: it only lets the owner choose a plan through Checkout. Switching back is refused while a live subscription
   * exists (it would leave the agency paying Stripe for a plan Travana no longer tracks). Done inside the agency's
   * billing lock so a webhook cannot slip a subscription in between the check and the write.
   */
  async setMode(orgId: string, mode: BillingMode, actor: RequestActor): Promise<PlatformBillingModeResult> {
    await requireOrg(orgId);
    if (mode === "stripe" && !isBillingConfigured()) throw billingNotConfigured();

    const outcome = await billingRepository.withOrgLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode === mode) return { changed: false, previous: account.billingMode };
      if (mode === "manual" && hasLiveSubscription(account)) {
        throw new AppError(
          `This agency has a live subscription (${account.status}). End it in Stripe first; it can then be moved back to manual billing.`,
          409,
          true,
          "BILLING_LIVE_SUBSCRIPTION",
        );
      }
      // An ended Stripe subscription may have left the agency locked; a manual agency is never locked.
      await billingRepository.update(orgId, { billingMode: mode, lockedAt: null });
      return { changed: true, previous: account.billingMode };
    });
    billingLockService.invalidate(orgId);
    if (outcome.changed) await recordAudit(actor, "org.billing.mode.change", orgId, { from: outcome.previous, to: mode });
    return { billingMode: mode, changed: outcome.changed };
  },

  /** Re-reads the subscription from Stripe and applies it (what a webhook would do), then reports the result. */
  async resync(orgId: string, actor: RequestActor): Promise<PlatformResyncResult> {
    await requireOrg(orgId);
    const account = await billingRepository.getOrCreate(orgId);
    if (account.billingMode !== "stripe") throw new AppError("This agency is managed by Travana. Switch it to Stripe billing first.", 409, true, "BILLING_NOT_STRIPE");
    if (!account.stripeSubscriptionId) throw new AppError("This agency has no Stripe subscription to sync yet.", 409, true, "BILLING_NO_SUBSCRIPTION");

    const outcome = await billingReconcileService.syncOrg(orgId);
    if (!outcome) throw new AppError("This agency has no Stripe subscription to sync yet.", 409, true, "BILLING_NO_SUBSCRIPTION");
    await recordAudit(actor, "org.billing.resync", orgId, { status: outcome.status, planCode: outcome.planCode, locked: outcome.locked, lockChanged: outcome.lockChanged });
    return { status: outcome.status, planCode: outcome.planCode, locked: outcome.locked, lockChanged: outcome.lockChanged };
  },

  /**
   * Adds account credit (pounds, positive, at most £1,000 a time) that Stripe takes off the agency's next invoices.
   * The client-made requestId is the Stripe idempotency key, so a retried click credits once.
   */
  async grantCredit(orgId: string, input: PlatformCreditInput, actor: RequestActor): Promise<PlatformCreditResult> {
    await requireOrg(orgId);
    const gateway = await getBillingGateway();
    const account = await billingRepository.getOrCreate(orgId);
    if (account.billingMode !== "stripe") throw new AppError("This agency is managed by Travana. Switch it to Stripe billing first.", 409, true, "BILLING_NOT_STRIPE");
    if (!account.stripeCustomerId) throw new AppError("This agency has no Stripe customer yet (it has not opened Checkout).", 409, true, "BILLING_NO_CUSTOMER");

    const amountCents = Math.round(input.amountPounds * 100);
    await gateway.creditCustomer(
      { customerId: account.stripeCustomerId, amountCents, description: `Credit from Travana: ${input.reason}` },
      { idempotencyKey: billingIdempotencyKey("credit", orgId, input.requestId) },
    );
    let balanceCents: number | null = null;
    try {
      balanceCents = await gateway.getCustomerCreditCents(account.stripeCustomerId);
    } catch (err) {
      console.error("[platform-admin-billing] credit balance read failed:", err);
    }
    await recordAudit(actor, "org.billing.credit", orgId, { amountCents, reason: input.reason, balanceCents, requestId: input.requestId });
    return { creditedCents: amountCents, balanceCents };
  },

  /**
   * The Super Admin's plan switch writes the agency's plan directly, which is right for a manual agency. For one with a
   * live Stripe subscription the plan lives in Stripe (the next sync would undo the edit), so it is refused with a clear
   * message instead of being quietly overwritten.
   */
  async assertPlanChangeAllowed(orgId: string): Promise<void> {
    const account = await billingRepository.findByOrgId(orgId);
    if (account && account.billingMode === "stripe" && hasLiveSubscription(account)) {
      throw new AppError(
        "This agency pays through Stripe and has a live subscription, so its plan is managed there. Change it in Stripe, or ask the owner to change it on their Billing page.",
        409,
        true,
        "BILLING_STRIPE_MANAGED",
      );
    }
  },
};
