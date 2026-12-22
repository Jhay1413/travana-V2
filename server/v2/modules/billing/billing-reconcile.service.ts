import type { OrgBillingAccount } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { billingRepository } from "./billing.repository";
import { billingLockService } from "./billing-lock.service";
import { billingSyncService } from "./billing-sync.service";
import { billingWebhookService } from "./billing-webhook.service";
import { stripeWebhookEventRepository } from "./stripe-webhook-event.repository";
import { getBillingGateway, type BillingGateway } from "./stripe/billing-gateway";

/** Stripe stops redelivering after about three days, so only events newer than that are worth retrying here. */
export const RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
/** Per run; a backlog bigger than this is finished by the next nights. */
export const RETRY_BATCH = 100;

export interface ReconcileSummary {
  /** False when billing is not configured (no Stripe key): nothing was done. */
  configured: boolean;
  orgsChecked: number;
  orgsFailed: number;
  /** Agencies whose locked state differs after the re-sync (a missed webhook was caught). */
  lockChanged: number;
  eventsRetried: number;
  eventsFailed: number;
}

export interface SyncOutcome {
  status: OrgBillingAccount["status"];
  planCode: string | null;
  locked: boolean;
  /** The access lock was switched on or off by this sync. */
  lockChanged: boolean;
}

/**
 * Re-fetches one Stripe-managed agency's subscription and applies it exactly as a webhook would, inside the agency's
 * billing lock (so it never interleaves with a webhook). Null when the agency is not in Stripe mode or has no subscription.
 */
async function syncOrgWith(gateway: BillingGateway, orgId: string): Promise<SyncOutcome | null> {
  const outcome = await billingRepository.withOrgLock(orgId, async (): Promise<SyncOutcome | null> => {
    const account = await billingRepository.findByOrgId(orgId);
    if (!account || account.billingMode !== "stripe" || !account.stripeSubscriptionId) return null;
    const sub = await gateway.getSubscription(account.stripeSubscriptionId);
    if (sub.customerId !== account.stripeCustomerId) throw new AppError("Subscription belongs to another customer", 409);
    const result = await billingSyncService.applySubscriptionState(orgId, sub);
    if (result.scheduleSpent && sub.scheduleId) {
      await gateway.releaseSchedule(sub.scheduleId);
      await billingSyncService.clearSchedule(orgId);
    }
    const locked = result.account.lockedAt !== null;
    return { status: result.account.status, planCode: result.account.planCode, locked, lockChanged: (account.lockedAt !== null) !== locked };
  });
  billingLockService.invalidate(orgId);
  return outcome;
}

export const billingReconcileService = {
  /** One agency's re-sync from Stripe (the nightly job's unit, and the Super Admin's "Resync" button). */
  async syncOrg(orgId: string): Promise<SyncOutcome | null> {
    return syncOrgWith(await getBillingGateway(), orgId);
  },

  /**
   * The nightly safety net for missed or failed webhooks. For every Stripe-managed agency with a subscription the
   * subscription is re-read from Stripe and applied exactly as a webhook would (one agency at a time, each in its own
   * lock and transaction, so one broken agency never blocks the rest); then stored events that failed, or were left
   * half-handled by a crashed worker, are handled again through the webhook claim. Never throws.
   */
  async run(now: Date = new Date()): Promise<ReconcileSummary> {
    const summary: ReconcileSummary = { configured: true, orgsChecked: 0, orgsFailed: 0, lockChanged: 0, eventsRetried: 0, eventsFailed: 0 };
    let gateway: BillingGateway;
    try {
      gateway = await getBillingGateway();
    } catch {
      summary.configured = false;
      return summary;
    }

    try {
      const orgIds = await billingRepository.listStripeSubscribedOrgIds();
      for (const orgId of orgIds) {
        summary.orgsChecked += 1;
        try {
          const outcome = await syncOrgWith(gateway, orgId);
          if (outcome?.lockChanged) summary.lockChanged += 1;
        } catch (err) {
          summary.orgsFailed += 1;
          console.error(`[billing-reconcile] agency ${orgId} failed:`, err instanceof Error ? err.message : err);
        }
      }
    } catch (err) {
      console.error("[billing-reconcile] could not list agencies:", err instanceof Error ? err.message : err);
    }

    try {
      const stuck = await stripeWebhookEventRepository.listRetryable(now, RETRY_WINDOW_MS, RETRY_BATCH);
      for (const stored of stuck) {
        try {
          const outcome = await billingWebhookService.retryStored(stored);
          if (outcome === "failed") summary.eventsFailed += 1;
          else if (outcome !== "duplicate") summary.eventsRetried += 1;
        } catch (err) {
          summary.eventsFailed += 1;
          console.error(`[billing-reconcile] retry of ${stored.id} failed:`, err instanceof Error ? err.message : err);
        }
      }
    } catch (err) {
      console.error("[billing-reconcile] could not list stuck events:", err instanceof Error ? err.message : err);
    }
    return summary;
  },
};
