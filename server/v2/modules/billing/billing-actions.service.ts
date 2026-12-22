import { createHash } from "node:crypto";
import type { ActivityEntry } from "../activity-log/activity-log.types";
import type {
  BillingPaymentMethodItem,
  BillingRedirect,
  InvoiceEmailed,
  PaymentMethodDefaulted,
  PaymentMethodSetupType,
  PlanCancelScheduled,
  PlanChangeApplied,
  PlanChangeInput,
  PlanChangePreview,
  PlanPaused,
  PromoApplied,
  BillingDetailsInput,
} from "@shared/billing/billing-actions.contract";
import { normalizeVatNumber } from "@shared/billing/billing-details.rules";
import type { BillingDetails } from "@shared/billing/billing-view.contract";
import type { OrgBillingAccount, Plan } from "@shared/schema";
import { isBillingConfigured } from "../../config/stripe";
import { getEmailProvider } from "../../../services/email-provider";
import { AppError } from "../../utils/error-handler";
import { escapeHtml } from "../../utils/escape-html";
import { isProductionRuntime, resolveLinkBase } from "../../utils/link-base";
import { getPublicBaseUrl } from "../../utils/public-url";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { branchRepository } from "../branch/branch.repository";
import { organizationSeatService } from "../organization/organization-seat.service";
import { planRepository } from "../plan/plan.repository";
import { planService } from "../plan/plan.service";
import { billingRepository } from "./billing.repository";
import { toBillingDetails } from "./billing.service";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { billingLockService } from "./billing-lock.service";
import {
  addMonthsUtc,
  billingIdempotencyKey,
  checkoutBlockers,
  classifyPlanChange,
  periodPriceCents,
  planChangeBlockers,
  startOfUtcDay,
  type PlanChangeKind,
} from "./billing-plan-change";
import { billingSyncService, hasLiveSubscription } from "./billing-sync.service";
import { getBillingGateway, type BillingGateway, type GatewayPromotionCode } from "./stripe/billing-gateway";

/** Who is acting: the agency owner (a Super Admin signed in as the agency never gets here; the route refuses them first). */
export type BillingActor = Pick<Scope, "orgId" | "userId">;

const PAUSE_MONTHS = 1;
const PAUSE_COOLDOWN_MONTHS = 12;

// ---- Errors ---------------------------------------------------------------------------------------------------------

export function managedByTravana(): AppError {
  return new AppError("Your plan is managed by Travana, so changes are made by us. Please contact us.", 409, true, "BILLING_MANAGED_BY_TRAVANA");
}

function noSubscription(): AppError {
  return new AppError("You don’t have a plan to change yet. Choose a plan to get started.", 409, true, "BILLING_NO_SUBSCRIPTION");
}

// ---- Small helpers --------------------------------------------------------------------------------------------------

const stampOf = (account: Pick<OrgBillingAccount, "updatedAt">): number => account.updatedAt.getTime();
const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};
const iso = (d: Date): string => d.toISOString();

async function logAction(actor: BillingActor, entry: ActivityEntry): Promise<void> {
  await activityLogService.write({ orgId: actor.orgId, userId: actor.userId }, { entityType: "billing", ...entry });
}

/** Stripe agencies only; the gateway is fetched first so an unconfigured server answers 503 before anything else. */
async function loadStripeAccount(orgId: string): Promise<{ gateway: BillingGateway; account: OrgBillingAccount }> {
  const gateway = await getBillingGateway();
  const account = await billingRepository.getOrCreate(orgId);
  if (account.billingMode !== "stripe") throw managedByTravana();
  return { gateway, account };
}

interface LiveIds {
  customerId: string;
  subscriptionId: string;
}

function requireLive(account: OrgBillingAccount): LiveIds {
  if (!hasLiveSubscription(account) || !account.stripeCustomerId || !account.stripeSubscriptionId) throw noSubscription();
  return { customerId: account.stripeCustomerId, subscriptionId: account.stripeSubscriptionId };
}

/** A plan is changed, paused or cancelled only while it is running normally. */
function requireRunning(account: OrgBillingAccount, what: string): void {
  if (account.status === "active" || account.status === "trialing") return;
  if (account.status === "past_due" || account.status === "unpaid") {
    throw new AppError(`Please pay your outstanding invoice before you ${what}.`, 409, true, "BILLING_PAYMENT_OVERDUE");
  }
  if (account.status === "paused") throw new AppError(`Resume your plan before you ${what}.`, 409, true, "BILLING_PLAN_PAUSED");
  throw new AppError(`Your plan can’t be changed right now, so you can’t ${what}.`, 409, true, "BILLING_STATE_NOT_ALLOWED");
}

function linkBase(requestOrigin: string | null): string {
  return resolveLinkBase({ configured: getPublicBaseUrl(), requestOrigin, isProduction: isProductionRuntime() });
}

const shortHash = (value: string): string => createHash("sha1").update(value).digest("hex").slice(0, 10);

/** The Stripe customer of the agency, created (once, under the agency's lock) when it has none. */
async function ensureCustomer(gateway: BillingGateway, account: OrgBillingAccount): Promise<string> {
  if (account.stripeCustomerId) return account.stripeCustomerId;
  const profile = await billingRepository.findOrganizationProfile(account.orgId);
  const customer = await gateway.createCustomer(
    { orgId: account.orgId, name: account.companyName ?? profile?.name ?? "Travana agency", email: account.invoiceEmails[0] ?? null },
    { idempotencyKey: billingIdempotencyKey("customer", account.orgId) },
  );
  await billingRepository.update(account.orgId, { stripeCustomerId: customer.id });
  return customer.id;
}

/**
 * Runs `fn` under the agency's billing lock and, once the transaction has COMMITTED, drops the access gate's cached
 * answer (pause, resume and a payment can all move the lock). Dropping it earlier would let a request re-cache the
 * old state before the new one is visible.
 */
async function withBillingLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const result = await billingRepository.withOrgLock(orgId, fn);
  billingLockService.invalidate(orgId);
  return result;
}

/** Re-reads the subscription from Stripe and writes it to the account, so the page is right without waiting for the webhook. */
async function refreshAndApply(gateway: BillingGateway, orgId: string, subscriptionId: string): Promise<void> {
  const sub = await gateway.getSubscription(subscriptionId);
  const result = await billingSyncService.applySubscriptionState(orgId, sub);
  if (result.scheduleSpent && sub.scheduleId) {
    await gateway.releaseSchedule(sub.scheduleId);
    await billingSyncService.clearSchedule(orgId);
  }
}

interface ResolvedTarget {
  plan: Plan;
  priceId: string;
  periodCents: number;
}

/** The plan the agency asked for, if it may be chosen: it exists, is active and public, and has a price for the interval. */
async function resolveTarget(input: PlanChangeInput): Promise<ResolvedTarget> {
  const plan = await planRepository.findByCode(input.planCode);
  if (!plan) throw new AppError("That plan doesn’t exist.", 404, true, "BILLING_PLAN_NOT_FOUND");
  if (!plan.isActive || !plan.isPublic) throw new AppError("That plan isn’t available any more.", 409, true, "BILLING_PLAN_UNAVAILABLE");
  const priceId = input.interval === "year" ? plan.stripePriceYearlyId : plan.stripePriceMonthlyId;
  const periodCents = periodPriceCents(plan, input.interval);
  if (!priceId || periodCents === null) {
    throw new AppError(`${plan.name} can’t be paid ${input.interval === "year" ? "yearly" : "monthly"} yet.`, 409, true, "BILLING_PLAN_NOT_AVAILABLE_FOR_INTERVAL");
  }
  return { plan, priceId, periodCents };
}

interface Evaluation {
  target: ResolvedTarget;
  kind: PlanChangeKind;
  blockers: string[];
  effectiveAt: Date;
}

/** Everything a plan change depends on, read once: used by the preview and, again inside the lock, by the change itself. */
async function evaluateChange(gateway: BillingGateway, orgId: string, account: OrgBillingAccount, input: PlanChangeInput, now: Date): Promise<Evaluation> {
  const ids = requireLive(account);
  requireRunning(account, "change your plan");
  // A plan that is ending must not be changed: an immediate change would charge proration for a plan that is going away,
  // and a scheduled one would quietly undo the cancellation.
  if (account.cancelAtPeriodEnd) throw cancelPending();
  const [current, target, seats, branchesUsed, sub] = await Promise.all([
    planService.getOrgPlan(orgId),
    resolveTarget(input),
    organizationSeatService.getUsage(orgId),
    branchRepository.countByOrg(orgId),
    gateway.getSubscription(ids.subscriptionId),
  ]);
  // Direction is judged against what the subscription really pays (a grandfathered price), not the catalogue's price.
  const kind = classifyPlanChange(current, account.interval ?? "month", target.plan, input.interval, sub?.unitAmountCents);
  const blockers = planChangeBlockers(target.plan, { seatsUsed: seats.used, branchesUsed });
  const effectiveAt = kind.timing === "immediate" ? now : (account.currentPeriodEnd ?? now);
  return { target, kind, blockers, effectiveAt };
}

function cancelPending(): AppError {
  return new AppError("Your plan is set to end. Undo the cancellation first, then you can change your plan.", 409, true, "BILLING_CANCEL_PENDING");
}

function unchanged(): AppError {
  return new AppError("You’re already on this plan.", 409, true, "BILLING_PLAN_UNCHANGED");
}

function blocked(reasons: string[]): AppError {
  return new AppError(reasons.join(" "), 409, true, "BILLING_PLAN_BLOCKED", { reasons });
}

/** "10% off", "£5 off", or the coupon's own name when it has no simple amount. */
export function describePromotion(promo: Pick<GatewayPromotionCode, "percentOff" | "amountOffCents" | "name" | "code">): string {
  if (promo.percentOff !== null) return `${Number.isInteger(promo.percentOff) ? promo.percentOff : promo.percentOff.toFixed(1)}% off`;
  if (promo.amountOffCents !== null) {
    const pounds = promo.amountOffCents / 100;
    return `£${Number.isInteger(pounds) ? pounds : pounds.toFixed(2)} off`;
  }
  return promo.name ?? promo.code;
}

function invoiceEmailBody(number: string | null, url: string, orgName: string): { subject: string; html: string; text: string } {
  const label = number ?? "invoice";
  return {
    subject: `Your Travana invoice ${label}`,
    text: `Here is the Travana invoice ${label} for ${orgName}.\n\nView or download it here:\n${url}\n`,
    html: `<p>Here is the Travana invoice <strong>${escapeHtml(label)}</strong> for ${escapeHtml(orgName)}.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#1F2D44;color:#fff;text-decoration:none;border-radius:8px">View invoice</a></p>`,
  };
}

// ---- The actions ----------------------------------------------------------------------------------------------------

export const billingActionsService = {
  // 1. Checkout (a first plan, or coming back after the plan ended)

  async startCheckout(actor: BillingActor, input: PlanChangeInput, requestOrigin: string | null): Promise<BillingRedirect> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const redirect = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      if (hasLiveSubscription(account)) throw new AppError("You already have a plan. Use Change plan instead.", 409, true, "BILLING_ALREADY_SUBSCRIBED");
      const target = await resolveTarget(input);
      // The same fit check as a plan change: an agency coming back after its plan ended must not pick a plan smaller than
      // its current users and shops (that would bypass the downgrade rule).
      const [seats, branchesUsed] = await Promise.all([organizationSeatService.getUsage(orgId), branchRepository.countByOrg(orgId)]);
      const fit = checkoutBlockers(target.plan, { seatsUsed: seats.used, branchesUsed });
      if (fit.length > 0) throw blocked(fit);
      const customerId = await ensureCustomer(gateway, account);
      const base = linkBase(requestOrigin);
      const session = await gateway.createSubscriptionCheckout(
        {
          customerId,
          orgId,
          priceId: target.priceId,
          paymentMethodTypes: ["card", "bacs_debit"],
          successUrl: `${base}/agency/billing?checkout=success`,
          cancelUrl: `${base}/agency/billing?checkout=cancel`,
        },
        { idempotencyKey: billingIdempotencyKey("checkout", orgId, target.priceId, account.stripeSubscriptionId, shortHash(base)) },
      );
      if (!session.url) throw new AppError("We couldn’t start the payment page. Please try again.", 502, true, "BILLING_CHECKOUT_FAILED");
      return { url: session.url, planName: target.plan.name };
    });
    await logAction(actor, {
      action: "billing.checkout.started",
      summary: `Started checkout for ${redirect.planName} (${input.interval === "year" ? "yearly" : "monthly"})`,
      metadata: { plan: input.planCode, interval: input.interval },
    });
    return { url: redirect.url };
  },

  // 2. What a plan change would cost and when it would happen

  async previewPlanChange(orgId: string, input: PlanChangeInput, now: Date = new Date()): Promise<PlanChangePreview> {
    const { gateway, account } = await loadStripeAccount(orgId);
    const { target, kind, blockers, effectiveAt } = await evaluateChange(gateway, orgId, account, input, now);
    if (kind.direction === "unchanged") throw unchanged();

    let amountDueTodayCents = 0;
    let vatTodayCents = 0;
    let payTodayCents = 0;
    // Only a change that happens now costs something today, and only if nothing stops it.
    if (kind.timing === "immediate" && blockers.length === 0) {
      const ids = requireLive(account);
      const preview = await gateway.previewInvoice({ customerId: ids.customerId, subscriptionId: ids.subscriptionId, newPriceId: target.priceId });
      // Net after discounts, the VAT on it, and what is really taken today once account credit is used up.
      amountDueTodayCents = Math.max(0, preview.totalExcludingTaxCents);
      vatTodayCents = Math.max(0, preview.taxCents);
      payTodayCents = Math.max(0, preview.amountDueCents);
    }
    return {
      planCode: target.plan.code,
      planName: target.plan.name,
      interval: input.interval,
      direction: kind.direction,
      timing: kind.timing,
      effectiveAt: iso(effectiveAt),
      amountDueTodayCents,
      vatTodayCents,
      payTodayCents,
      recurringCents: target.periodCents,
      currency: target.plan.currency,
      blocked: blockers.length > 0,
      blockedReasons: blockers,
    };
  },

  // 3. Apply a plan change (now, or at renewal through a subscription schedule)

  async changePlan(actor: BillingActor, input: PlanChangeInput, now: Date = new Date()): Promise<PlanChangeApplied> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const applied = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      const { target, kind, blockers, effectiveAt } = await evaluateChange(gateway, orgId, account, input, now);
      if (kind.direction === "unchanged") throw unchanged();
      if (blockers.length > 0) throw blocked(blockers);

      const stamp = stampOf(account);
      if (kind.timing === "immediate") {
        // A subscription held by a schedule cannot be swapped: let the old scheduled change go first.
        if (account.stripeScheduleId) {
          await gateway.releaseSchedule(account.stripeScheduleId, { idempotencyKey: billingIdempotencyKey("plan-release", orgId, account.stripeScheduleId) });
        }
        await gateway.changeSubscriptionNow(
          { subscriptionId: ids.subscriptionId, newPriceId: target.priceId },
          { idempotencyKey: billingIdempotencyKey("plan-now", orgId, ids.subscriptionId, target.priceId, stamp) },
        );
      } else {
        await gateway.scheduleSubscriptionChange(
          { subscriptionId: ids.subscriptionId, newPriceId: target.priceId },
          { idempotencyKey: billingIdempotencyKey("plan-schedule", orgId, ids.subscriptionId, target.priceId, stamp) },
        );
      }
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
      return { planCode: target.plan.code, planName: target.plan.name, interval: input.interval, timing: kind.timing, effectiveAt: iso(effectiveAt) } satisfies PlanChangeApplied;
    });
    await logAction(actor, {
      action: applied.timing === "immediate" ? "billing.plan.changed" : "billing.plan.scheduled",
      summary: applied.timing === "immediate" ? `Changed plan to ${applied.planName}` : `Scheduled a change to ${applied.planName} for the end of the period`,
      metadata: { plan: applied.planCode, interval: applied.interval, effectiveAt: applied.effectiveAt },
    });
    return applied;
  },

  /** Cancels a plan change that was scheduled for renewal. */
  async cancelPendingChange(actor: BillingActor): Promise<void> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const planCode = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      if (!account.stripeScheduleId || !account.pendingPlanCode) throw new AppError("There is no scheduled plan change to cancel.", 409, true, "BILLING_NO_PENDING_CHANGE");
      await gateway.releaseSchedule(account.stripeScheduleId, { idempotencyKey: billingIdempotencyKey("plan-pending-cancel", orgId, account.stripeScheduleId) });
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
      // The schedule is gone at Stripe; make sure the account forgets it even if the subscription still reported it.
      await billingSyncService.clearSchedule(orgId);
      return account.pendingPlanCode;
    });
    await logAction(actor, { action: "billing.plan.schedule_canceled", summary: "Canceled the scheduled plan change", metadata: { plan: planCode } });
  },

  // 4. Payment methods

  async listPaymentMethods(orgId: string): Promise<BillingPaymentMethodItem[]> {
    const account = await billingRepository.getOrCreate(orgId);
    if (account.billingMode !== "stripe" || !account.stripeCustomerId) return [];
    const gateway = await getBillingGateway();
    const customerId = account.stripeCustomerId;
    const [all, customer] = await Promise.all([gateway.listPaymentMethods(customerId), gateway.getCustomer(customerId)]);
    // Only methods that belong to this agency's own customer are ever shown (or accepted back).
    const methods = all.filter((m) => m.customerId === customerId);
    const defaultId = customer.defaultPaymentMethodId ?? methods[0]?.id ?? null;
    return methods.map((m) => ({ id: m.id, type: m.type, label: m.label, isDefault: m.id === defaultId }));
  },

  async startPaymentMethodSetup(actor: BillingActor, type: PaymentMethodSetupType, requestOrigin: string | null): Promise<BillingRedirect> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const url = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const customerId = await ensureCustomer(gateway, account);
      const base = linkBase(requestOrigin);
      const session = await gateway.createSetupCheckout(
        {
          customerId,
          orgId,
          paymentMethodTypes: [type],
          successUrl: `${base}/agency/billing?setup=success`,
          cancelUrl: `${base}/agency/billing?setup=cancel`,
        },
        { idempotencyKey: billingIdempotencyKey("setup", orgId, type, stampOf(account), shortHash(base)) },
      );
      if (!session.url) throw new AppError("We couldn’t start the payment page. Please try again.", 502, true, "BILLING_CHECKOUT_FAILED");
      return session.url;
    });
    await logAction(actor, {
      action: "billing.payment_method.setup_started",
      summary: type === "bacs_debit" ? "Started setting up a Direct Debit" : "Started adding a card",
      metadata: { type },
    });
    return { url };
  },

  async setDefaultPaymentMethod(actor: BillingActor, paymentMethodId: string): Promise<PaymentMethodDefaulted> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const label = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      if (!account.stripeCustomerId) throw new AppError("That payment method isn’t on your account.", 404, true, "BILLING_PAYMENT_METHOD_NOT_FOUND");
      const customerId = account.stripeCustomerId;
      // The id comes from the browser: it only counts when Stripe lists it under THIS agency's customer.
      const owned = (await gateway.listPaymentMethods(customerId)).find((m) => m.id === paymentMethodId && m.customerId === customerId);
      if (!owned) throw new AppError("That payment method isn’t on your account.", 404, true, "BILLING_PAYMENT_METHOD_NOT_FOUND");
      await gateway.setDefaultPaymentMethod(
        { customerId, paymentMethodId: owned.id, subscriptionId: hasLiveSubscription(account) ? account.stripeSubscriptionId : null },
        { idempotencyKey: billingIdempotencyKey("default-method", orgId, owned.id, stampOf(account)) },
      );
      await billingSyncService.applyDefaultPaymentMethod(orgId, { type: owned.type, label: owned.label });
      return owned.label;
    });
    await logAction(actor, { action: "billing.payment_method.changed", summary: `Made ${label} the default payment method`, metadata: { method: label } });
    return { label };
  },

  // 5. Billing details (the only action open to a manual-mode agency; pushed to Stripe when it has a customer)

  async saveDetails(actor: BillingActor, input: BillingDetailsInput): Promise<BillingDetails> {
    const { orgId } = actor;
    const gateway = isBillingConfigured() ? await getBillingGateway() : null;
    const saved = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      const values = {
        companyName: input.companyName.trim(),
        addressLine1: input.addressLine1.trim(),
        addressLine2: clean(input.addressLine2),
        city: input.city.trim(),
        postalCode: input.postalCode.trim(),
        country: (input.country ?? "GB").trim().toUpperCase(),
        vatNumber: clean(input.vatNumber) ? normalizeVatNumber(input.vatNumber as string) : null,
        invoiceEmails: input.invoiceEmails.map((e) => e.trim()),
        poNumber: clean(input.poNumber),
      };
      const updated = await billingRepository.update(orgId, values);
      if (!updated) throw new AppError("Billing account not found", 404);
      if (gateway && account.stripeCustomerId) {
        await gateway.updateCustomerDetails(
          account.stripeCustomerId,
          {
            name: values.companyName,
            email: values.invoiceEmails[0] ?? null,
            addressLine1: values.addressLine1,
            addressLine2: values.addressLine2,
            city: values.city,
            postalCode: values.postalCode,
            country: values.country,
            vatNumber: values.vatNumber,
            poNumber: values.poNumber,
          },
          { idempotencyKey: billingIdempotencyKey("details", orgId, stampOf(account)) },
        );
      }
      return toBillingDetails(updated);
    });
    await logAction(actor, { action: "billing.details.updated", summary: "Updated the billing details", metadata: { emails: saved.invoiceEmails.length, vat: saved.vatNumber !== null } });
    return saved;
  },

  // 6. Promo code

  async applyPromo(actor: BillingActor, rawCode: string): Promise<PromoApplied> {
    const { orgId } = actor;
    const code = rawCode.trim();
    const { gateway, account: first } = await loadStripeAccount(orgId);
    if (!hasLiveSubscription(first)) {
      throw new AppError("Choose a plan first, then enter the code at checkout.", 409, true, "BILLING_PROMO_NEEDS_PLAN");
    }
    const promo = await gateway.findPromotionCode(code);
    if (!promo || !promo.active) throw new AppError("That code isn’t valid. Check it and try again.", 400, true, "BILLING_PROMO_INVALID");

    const description = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      const ids = requireLive(account);
      await gateway.applyPromotionCode(
        { subscriptionId: ids.subscriptionId, promotionCodeId: promo.id },
        { idempotencyKey: billingIdempotencyKey("promo", orgId, ids.subscriptionId, promo.id, stampOf(account)) },
      );
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
      return describePromotion(promo);
    });
    await logAction(actor, { action: "billing.promo.applied", summary: `Applied the promo code ${promo.code}`, metadata: { code: promo.code, discount: description } });
    return { description };
  },

  // 7. Pause / resume (collection paused for one month; the agency is locked, owner only, while paused)

  async pause(actor: BillingActor, now: Date = new Date()): Promise<PlanPaused> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const resumesAt = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      requireRunning(account, "pause it");
      if (account.cancelAtPeriodEnd) {
        throw new AppError("Your plan is set to end. Undo the cancellation first if you’d rather pause.", 409, true, "BILLING_CANCEL_PENDING");
      }
      if (account.lastPausedAt && account.lastPausedAt.getTime() > addMonthsUtc(now, -PAUSE_COOLDOWN_MONTHS).getTime()) {
        throw new AppError("You can pause once every 12 months, and you already have in that time.", 409, true, "BILLING_PAUSE_LIMIT");
      }
      const restart = startOfUtcDay(addMonthsUtc(now, PAUSE_MONTHS));
      await gateway.pauseCollection(
        { subscriptionId: ids.subscriptionId, resumesAt: restart },
        { idempotencyKey: billingIdempotencyKey("pause", orgId, ids.subscriptionId, restart.toISOString().slice(0, 10), stampOf(account)) },
      );
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
      return restart;
    });
    await logAction(actor, { action: "billing.subscription.paused", summary: "Paused the plan for 1 month", metadata: { resumesAt: iso(resumesAt) } });
    return { resumesAt: iso(resumesAt) };
  },

  async resume(actor: BillingActor): Promise<void> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      if (account.status !== "paused") throw new AppError("Your plan isn’t paused.", 409, true, "BILLING_NOT_PAUSED");
      await gateway.resumeCollection(ids.subscriptionId, { idempotencyKey: billingIdempotencyKey("resume", orgId, ids.subscriptionId, stampOf(account)) });
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
    });
    await logAction(actor, { action: "billing.subscription.resumed", summary: "Resumed the plan" });
  },

  // 8. Cancel at the end of the period (no refund) and undo

  async cancel(actor: BillingActor): Promise<PlanCancelScheduled> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    const endsAt = await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      if (account.cancelAtPeriodEnd) throw new AppError("Your plan is already set to end.", 409, true, "BILLING_CANCEL_PENDING");
      // A plan held by a schedule cannot also be set to end: the scheduled change is dropped, as the plan is ending anyway.
      if (account.stripeScheduleId) {
        await gateway.releaseSchedule(account.stripeScheduleId, { idempotencyKey: billingIdempotencyKey("cancel-release", orgId, account.stripeScheduleId) });
      }
      await gateway.setCancelAtPeriodEnd(ids.subscriptionId, true, { idempotencyKey: billingIdempotencyKey("cancel", orgId, ids.subscriptionId, stampOf(account)) });
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
      if (account.stripeScheduleId) await billingSyncService.clearSchedule(orgId);
      return account.currentPeriodEnd;
    });
    await logAction(actor, { action: "billing.subscription.cancel_scheduled", summary: "Set the plan to end at the end of the period", metadata: { endsAt: endsAt ? iso(endsAt) : null } });
    return { endsAt: endsAt ? iso(endsAt) : null };
  },

  async undoCancel(actor: BillingActor): Promise<void> {
    const { orgId } = actor;
    const gateway = await getBillingGateway();
    await withBillingLock(orgId, async () => {
      const account = await billingRepository.getOrCreate(orgId);
      if (account.billingMode !== "stripe") throw managedByTravana();
      const ids = requireLive(account);
      if (!account.cancelAtPeriodEnd) throw new AppError("Your plan isn’t set to end.", 409, true, "BILLING_NOT_CANCELING");
      await gateway.setCancelAtPeriodEnd(ids.subscriptionId, false, { idempotencyKey: billingIdempotencyKey("cancel-undo", orgId, ids.subscriptionId, stampOf(account)) });
      await refreshAndApply(gateway, orgId, ids.subscriptionId);
    });
    await logAction(actor, { action: "billing.subscription.cancel_undone", summary: "Undid the plan cancellation" });
  },

  // 9. "Email to accounts": the Stripe-hosted invoice link goes to the invoice email addresses

  async emailInvoice(actor: BillingActor, invoiceId: string): Promise<InvoiceEmailed> {
    const { orgId } = actor;
    const { gateway, account } = await loadStripeAccount(orgId);
    // The id comes from the browser: only this agency's own invoice rows can match.
    const row = await billingInvoiceRepository.findByOrgAndId(orgId, invoiceId);
    if (!row) throw new AppError("Invoice not found", 404);
    if (account.invoiceEmails.length === 0) {
      throw new AppError("Add an email address under Billing details first.", 409, true, "BILLING_NO_INVOICE_EMAILS");
    }
    const live = await gateway.getInvoice(row.stripeInvoiceId);
    if (!account.stripeCustomerId || live.customerId !== account.stripeCustomerId) throw new AppError("Invoice not found", 404);
    const url = live.hostedInvoiceUrl ?? row.hostedInvoiceUrl;
    if (!url) throw new AppError("This invoice has no online copy yet.", 409, true, "BILLING_INVOICE_NO_LINK");

    const profile = await billingRepository.findOrganizationProfile(orgId);
    const { subject, html, text } = invoiceEmailBody(row.number, url, account.companyName ?? profile?.name ?? "your agency");
    const provider = getEmailProvider();
    try {
      for (const to of account.invoiceEmails) await provider.send({ to, subject, html, text });
    } catch (err) {
      console.error("[billing] invoice email failed:", err);
      throw new AppError("We couldn’t send the email. Please try again.", 502, true, "BILLING_EMAIL_FAILED");
    }
    await logAction(actor, { action: "billing.invoice.emailed", summary: `Emailed invoice ${row.number ?? ""}`.trim(), metadata: { invoice: row.number, recipients: account.invoiceEmails.length } });
    return { sentTo: account.invoiceEmails };
  },
};
