import type { OrgBillingAccount, Plan } from "@shared/schema";
import type {
  BillingDetails,
  BillingNextPayment,
  BillingOverview,
  BillingPendingChange,
  BillingPlanSummary,
  BillingUsage,
} from "@shared/billing/billing-view.contract";
import type { PublicPlan } from "@shared/billing/plan.contract";
import { isBillingConfigured } from "../../config/stripe";
import { AppError } from "../../utils/error-handler";
import { organizationSeatService } from "../organization/organization-seat.service";
import { planRepository } from "../plan/plan.repository";
import { planService } from "../plan/plan.service";
import { platformAdminCreditsService } from "../platform-admin/platform-admin-credits.service";
import { usageService } from "../usage/usage.service";
import { billingRepository, type OrganizationProfile } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { hasLiveSubscription } from "./billing-sync.service";
import { getBillingGateway } from "./stripe/billing-gateway";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Statuses in which a renewal invoice is still coming. */
const RENEWING_STATUSES: ReadonlySet<OrgBillingAccount["status"]> = new Set(["trialing", "active", "past_due"]);

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** The billing contact the old Billing page kept in organization.settings.billing, mapped onto the account's columns. */
function legacyDetails(profile: OrganizationProfile): Partial<OrgBillingAccount> | null {
  const raw = profile.settings.billing;
  if (!raw || typeof raw !== "object") return null;
  const old = raw as Record<string, unknown>;
  const country = nonEmptyString(old.country);
  const email = nonEmptyString(old.contactEmail);
  const patch: Partial<OrgBillingAccount> = {
    companyName: nonEmptyString(old.companyName),
    addressLine1: nonEmptyString(old.addressLine1),
    addressLine2: nonEmptyString(old.addressLine2),
    city: nonEmptyString(old.city),
    postalCode: nonEmptyString(old.postalCode),
    vatNumber: nonEmptyString(old.vatNumber),
    ...(email ? { invoiceEmails: [email] } : {}),
    // The account stores a 2-letter code; the old form took free text, so only a code is carried over.
    ...(country && country.length === 2 ? { country: country.toUpperCase() } : {}),
  };
  const hasAny = Object.values(patch).some((v) => v !== null && !(Array.isArray(v) && v.length === 0));
  return hasAny ? patch : null;
}

function accountHasNoDetails(a: OrgBillingAccount): boolean {
  return !a.companyName && !a.addressLine1 && !a.addressLine2 && !a.city && !a.postalCode && !a.vatNumber && a.invoiceEmails.length === 0 && !a.poNumber;
}

export function toBillingDetails(a: OrgBillingAccount): BillingDetails {
  return {
    companyName: a.companyName,
    addressLine1: a.addressLine1,
    addressLine2: a.addressLine2,
    city: a.city,
    postalCode: a.postalCode,
    country: a.country,
    vatNumber: a.vatNumber,
    invoiceEmails: a.invoiceEmails,
    poNumber: a.poNumber,
  };
}

function toPlanSummary(plan: Plan, account: OrgBillingAccount): BillingPlanSummary {
  return {
    code: plan.code,
    name: plan.name,
    tagline: plan.tagline,
    priceCentsMonthly: plan.priceCents,
    priceCentsYearly: plan.priceCentsYearly,
    currency: plan.currency,
    interval: account.interval ?? "month",
    seatLimit: plan.seatLimit,
    branchLimit: plan.branchLimit,
  };
}

export const billingService = {
  /**
   * The Billing page's main read. Local data always; Stripe is asked (next payment, credit) only for an agency in
   * "stripe" mode with a live subscription, and a Stripe hiccup there leaves those two fields null instead of failing
   * the page. A manual-mode agency (or a server without a Stripe key) never causes a Stripe call.
   * `viewOnly` is true for a Super Admin signed in as the agency (the page then disables every control).
   */
  async getOverview(orgId: string, now: Date = new Date(), viewOnly = false): Promise<BillingOverview> {
    const profile = await billingRepository.findOrganizationProfile(orgId);
    if (!profile) throw new AppError("Organization not found", 404);

    const configured = isBillingConfigured();
    let account = await billingRepository.getOrCreate(orgId);

    // First read after this module arrived: the agency's old billing contact becomes the account's billing details.
    // Only the owner's own view copies it into the account (a GET that writes). A Super Admin looking in (view only)
    // sees the legacy values without anything being saved on the agency's behalf.
    if (accountHasNoDetails(account)) {
      const legacy = legacyDetails(profile);
      if (legacy) account = viewOnly ? { ...account, ...legacy } : ((await billingRepository.update(orgId, legacy)) ?? account);
    }

    const year = now.getUTCFullYear();
    const [plan, seats, spentRaw, pendingPlan] = await Promise.all([
      planService.getOrgPlan(orgId),
      organizationSeatService.getUsage(orgId),
      billingInvoiceRepository.summarizeYear(orgId, year),
      account.pendingPlanCode ? planRepository.findByCode(account.pendingPlanCode) : Promise.resolve(null),
    ]);

    const stripeLive = configured && account.billingMode === "stripe" && account.stripeCustomerId !== null && hasLiveSubscription(account);
    const nextPayment = stripeLive && RENEWING_STATUSES.has(account.status) && !account.cancelAtPeriodEnd ? await this.readNextPayment(account) : null;
    const creditCents = configured && account.billingMode === "stripe" && account.stripeCustomerId ? await this.readCredit(account.stripeCustomerId) : null;

    const pendingChange: BillingPendingChange | null = account.pendingPlanCode
      ? {
          planCode: account.pendingPlanCode,
          planName: pendingPlan?.name ?? account.pendingPlanCode,
          interval: account.pendingInterval,
          effectiveAt: iso(account.pendingEffectiveAt),
        }
      : null;

    return {
      configured,
      billingMode: account.billingMode,
      status: account.status,
      orgName: profile.name,
      memberSince: iso(profile.createdAt),
      plan: toPlanSummary(plan, account),
      currentPeriodEnd: iso(account.currentPeriodEnd),
      nextPayment,
      seats: { used: seats.used, limit: seats.limit },
      spent: { year, totalCents: spentRaw.paidCents, invoiceCount: spentRaw.paidCount, allPaid: spentRaw.unpaidCount === 0 },
      pendingChange,
      cancelAtPeriodEnd: account.cancelAtPeriodEnd,
      pausedUntil: account.status === "paused" ? iso(account.pauseResumesAt) : null,
      locked: account.lockedAt !== null,
      creditCents,
      paymentMethod: account.defaultPaymentMethodLabel ? { type: account.defaultPaymentMethodType ?? "card", label: account.defaultPaymentMethodLabel } : null,
      billingDetails: toBillingDetails(account),
      hasSubscription: hasLiveSubscription(account),
      viewOnly,
    };
  },

  /**
   * What the next renewal invoice will be, as Stripe itself will raise it (the subscription's real price, discounts and
   * credit; a scheduled downgrade is not applied until it starts). Null when Stripe cannot say (the page shows a dash).
   */
  async readNextPayment(account: OrgBillingAccount): Promise<BillingNextPayment | null> {
    if (!account.stripeCustomerId || !account.stripeSubscriptionId) return null;
    try {
      const gateway = await getBillingGateway();
      const preview = await gateway.previewRenewal({ customerId: account.stripeCustomerId, subscriptionId: account.stripeSubscriptionId });
      return { amountCents: preview.amountDueCents, currency: preview.currency, date: iso(account.currentPeriodEnd) };
    } catch (err) {
      console.error("[billing] next payment preview failed:", err);
      return null;
    }
  },

  async readCredit(customerId: string): Promise<number | null> {
    try {
      const gateway = await getBillingGateway();
      return await gateway.getCustomerCreditCents(customerId);
    } catch (err) {
      console.error("[billing] credit read failed:", err);
      return null;
    }
  },

  /**
   * The three metered rows only: Users, WhatsApp messages and Texts (the rest of the design's panel is not counted
   * anywhere yet). Display only; nothing here charges for going over.
   */
  async getUsage(orgId: string): Promise<BillingUsage> {
    const [plan, seats, usage, sms] = await Promise.all([
      planService.getOrgPlan(orgId),
      organizationSeatService.getUsage(orgId),
      usageService.getOrgUsageSummary(orgId),
      platformAdminCreditsService.getSummary(orgId),
    ]);
    return {
      rows: [
        { key: "users", label: "Users", used: seats.used, limit: seats.limit },
        {
          key: "whatsapp",
          label: "WhatsApp messages",
          used: usage.sendseven.sentCount,
          limit: usage.limits?.monthlySendsevenMsgLimit ?? plan.allowances?.whatsappMonthly ?? null,
        },
        { key: "sms", label: "Texts", used: sms.currentPeriod.creditsUsed, limit: sms.currentPeriod.allowance },
      ],
    };
  },

  /** The plans the chooser lists (active + public, plus the agency's own plan even when archived). */
  async listPlans(orgId: string): Promise<PublicPlan[]> {
    return planService.list(orgId);
  },
};
