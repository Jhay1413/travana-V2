import type { BillingInterval, BillingStatus } from "@shared/billing/billing-account.contract";
import type { OrgBillingAccount, Plan } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { organizationSeatService } from "../organization/organization-seat.service";
import { planRepository } from "../plan/plan.repository";
import { usageRepository } from "../usage/usage.repository";
import { billingRepository, type BillingAccountPatch } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import type { GatewayInvoice, GatewaySubscription } from "./stripe/billing-gateway";

/** Statuses in which the agency's plan on the organisation row follows the subscription. */
const PLAN_FOLLOWS_STATUS: ReadonlySet<BillingStatus> = new Set(["trialing", "active", "past_due", "paused", "unpaid"]);
/**
 * Statuses that put a Stripe-managed agency under the owner-only lock: agents cannot sign in, the owner can still reach
 * Billing to choose a plan again, data is kept. `canceled` covers an ended subscription, which is also what Stripe does
 * once every payment retry has failed.
 */
const LOCKED_STATUSES: ReadonlySet<BillingStatus> = new Set(["unpaid", "paused", "canceled"]);
/** Statuses of a subscription that is still the agency's current one. */
const LIVE_STATUSES: ReadonlySet<BillingStatus> = new Set(["trialing", "active", "past_due", "paused", "unpaid"]);

/** Stripe's subscription status as ours: a collection pause shows as "paused"; an expired first payment counts as ended. */
export function mapSubscriptionStatus(sub: Pick<GatewaySubscription, "status" | "paused">): BillingStatus {
  if (sub.paused && (sub.status === "active" || sub.status === "past_due" || sub.status === "trialing")) return "paused";
  switch (sub.status) {
    case "paused":
      return "paused";
    case "trialing":
    case "active":
    case "past_due":
    case "canceled":
    case "unpaid":
    case "incomplete":
      return sub.status;
    case "incomplete_expired":
      return "canceled";
  }
}

/**
 * True when the agency already has a subscription that is not over. A checkout for a new subscription must be refused
 * while this holds (it would leave two live subscriptions); the webhook then only ever sees one live subscription.
 */
export function hasLiveSubscription(account: Pick<OrgBillingAccount, "status" | "stripeSubscriptionId">): boolean {
  return account.stripeSubscriptionId !== null && LIVE_STATUSES.has(account.status);
}

export interface SeatWarning {
  used: number;
  limit: number;
}

export interface ApplyResult {
  account: OrgBillingAccount;
  /** The plan code the subscription's price maps to; null when neither the price id nor its metadata names a plan. */
  matchedPlanCode: string | null;
  /** True when the organisation's plan (what was actually applied) differs from the matched plan. */
  planChanged: boolean;
  /** The scheduled change has started (its phase is current): release the schedule at Stripe, then clearSchedule. */
  scheduleSpent: boolean;
  /** Set when the plan applied has fewer seats than people in use; the caller logs it after its transaction commits. */
  seatWarning: SeatWarning | null;
}

interface ResolvedPlan {
  plan: Plan;
  interval: BillingInterval | null;
}

/** By the price id first; an archived (grandfathered) price is not in the catalogue, so fall back to its planCode metadata. */
async function resolvePlan(priceId: string | null, metadataPlanCode: string | null, interval: BillingInterval | null): Promise<ResolvedPlan | null> {
  if (priceId) {
    const byPrice = await planRepository.findByStripePriceId(priceId);
    if (byPrice) return byPrice;
  }
  if (metadataPlanCode) {
    const byCode = await planRepository.findByCode(metadataPlanCode);
    if (byCode) return { plan: byCode, interval };
  }
  return null;
}

export const billingSyncService = {
  /**
   * The single writer of org_billing_account from Stripe state. Safe to call again with the same subscription. Callers
   * run it inside billingRepository.withOrgLock, with the subscription fetched inside that lock.
   *
   * - Account fields (status, plan, interval, periods, cancel, pause, pending change) are always written.
   * - The organisation's plan and seat limit change only for agencies in billingMode "stripe" and only while the
   *   subscription is live; a canceled one leaves organization.plan alone.
   * - Allowances (texts, WhatsApp) are copied from the plan only when the plan CHANGES, judged against
   *   organization.plan (what was really applied, so the first move from manual to Stripe copies them). Nothing marks a
   *   Super Admin override on those columns, so re-copying on every webhook would undo one.
   * - A price that is not in the catalogue (a grandfathered, archived Price) is matched through price.metadata.planCode;
   *   the subscriber then gets that plan's CURRENT seat and allowance values. With neither match the plan code is kept and logged.
   * - Locked (owner-only) while unpaid, paused or ended, for Stripe-managed agencies only.
   */
  async applySubscriptionState(orgId: string, sub: GatewaySubscription): Promise<ApplyResult> {
    const before = await billingRepository.getOrCreate(orgId);
    const status = mapSubscriptionStatus(sub);

    const match = await resolvePlan(sub.priceId, sub.planCode, sub.interval);
    if (sub.priceId && !match) {
      console.warn(`[billing-sync] org ${orgId}: price ${sub.priceId} (plan metadata ${sub.planCode ?? "none"}) matches no plan; keeping plan "${before.planCode ?? "none"}"`);
    }
    const planCode = match ? match.plan.code : before.planCode;

    const pending = sub.pendingChange;
    const pendingMatch = pending ? await resolvePlan(pending.priceId, pending.planCode, pending.interval) : null;
    if (pending && !pendingMatch) {
      console.warn(`[billing-sync] org ${orgId}: scheduled price ${pending.priceId} matches no plan`);
    }

    // An expired first checkout (never active) is not an ended subscription: it must not lock the agency.
    const neverActive = sub.status === "incomplete_expired" && (before.status === "none" || before.status === "incomplete");
    const locked = before.billingMode === "stripe" && LOCKED_STATUSES.has(status) && !neverActive;

    const now = new Date();
    const patch: BillingAccountPatch = {
      stripeCustomerId: sub.customerId,
      stripeSubscriptionId: sub.id,
      stripeScheduleId: sub.scheduleId,
      status,
      planCode,
      interval: sub.interval ?? before.interval,
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      canceledAt: sub.canceledAt,
      pauseResumesAt: status === "paused" ? sub.pauseResumesAt : null,
      pendingPlanCode: pendingMatch && pending ? pendingMatch.plan.code : null,
      pendingInterval: pendingMatch && pending ? (pendingMatch.interval ?? pending.interval) : null,
      pendingEffectiveAt: pendingMatch && pending ? pending.effectiveAt : null,
      lockedAt: locked ? (before.lockedAt ?? now) : null,
      lastSyncedAt: now,
      ...(status === "paused" && before.status !== "paused" ? { lastPausedAt: now } : {}),
    };
    const account = await billingRepository.update(orgId, patch);
    if (!account) throw new AppError("Billing account not found", 404);

    let planChanged = false;
    let seatWarning: SeatWarning | null = null;
    if (match) {
      const org = await billingRepository.findOrganizationPlan(orgId);
      planChanged = org?.plan !== match.plan.code;
      if (before.billingMode === "stripe" && PLAN_FOLLOWS_STATUS.has(status)) {
        await billingSyncService.applyPlanToOrganization(orgId, match.plan, planChanged);
        seatWarning = await billingSyncService.seatWarningFor(orgId, match.plan.seatLimit);
      }
    }

    // The scheduled phase is current now: the schedule has done its job and would only get in the way of the next change.
    const scheduleSpent =
      sub.scheduleId !== null &&
      sub.pendingChange === null &&
      before.pendingEffectiveAt !== null &&
      sub.scheduleCurrentPhaseStart !== null &&
      sub.scheduleCurrentPhaseStart.getTime() >= before.pendingEffectiveAt.getTime();

    return { account, matchedPlanCode: match ? match.plan.code : null, planChanged, scheduleSpent, seatWarning };
  },

  async applyPlanToOrganization(
    orgId: string,
    plan: { code: string; seatLimit: number | null; allowances: { smsMonthly?: number; whatsappMonthly?: number } },
    copyAllowances: boolean,
  ): Promise<void> {
    await billingRepository.applyOrganizationPlan(orgId, {
      plan: plan.code,
      seatLimit: plan.seatLimit,
      ...(copyAllowances && plan.allowances.smsMonthly !== undefined ? { monthlySmsCreditLimit: plan.allowances.smsMonthly } : {}),
    });
    if (copyAllowances) {
      await usageRepository.upsertLimits(orgId, {
        planTier: plan.code,
        ...(plan.allowances.whatsappMonthly !== undefined ? { monthlySendsevenMsgLimit: plan.allowances.whatsappMonthly } : {}),
      });
    }
  },

  /** Seats in use beyond the limit just applied (a downgrade with too many people): reported, never removes anyone. */
  async seatWarningFor(orgId: string, seatLimit: number | null): Promise<SeatWarning | null> {
    if (seatLimit === null) return null;
    const usage = await organizationSeatService.getUsage(orgId);
    return usage.used > seatLimit ? { used: usage.used, limit: seatLimit } : null;
  },

  /** After the spent schedule was released at Stripe: forget it and the pending change on the account. */
  async clearSchedule(orgId: string): Promise<void> {
    await billingRepository.update(orgId, { stripeScheduleId: null, pendingPlanCode: null, pendingInterval: null, pendingEffectiveAt: null });
  },

  /** Mirrors one Stripe invoice into billing_invoice. */
  async upsertInvoice(orgId: string, invoice: GatewayInvoice): Promise<void> {
    await billingInvoiceRepository.upsert({
      orgId,
      stripeInvoiceId: invoice.id,
      number: invoice.number,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      issuedAt: invoice.issuedAt,
      paidAt: invoice.paidAt,
      status: invoice.status,
      subtotalCents: invoice.subtotalCents,
      taxCents: invoice.taxCents,
      totalCents: invoice.totalCents,
      amountPaidCents: invoice.amountPaidCents,
      currency: invoice.currency,
      hostedInvoiceUrl: invoice.hostedInvoiceUrl,
      invoicePdfUrl: invoice.invoicePdfUrl,
      attemptCount: invoice.attemptCount,
    });
  },

  /** Caches the label of the agency's default payment method (display only). */
  async applyDefaultPaymentMethod(orgId: string, method: { type: string; label: string } | null): Promise<void> {
    await billingRepository.update(orgId, { defaultPaymentMethodType: method?.type ?? null, defaultPaymentMethodLabel: method?.label ?? null });
  },
};
