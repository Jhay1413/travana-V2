import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../config/stripe", () => ({ isBillingConfigured: vi.fn() }));
vi.mock("./billing.repository", () => ({ billingRepository: { findOrganizationProfile: vi.fn(), getOrCreate: vi.fn(), update: vi.fn() } }));
vi.mock("./billing-invoice.repository", () => ({ billingInvoiceRepository: { summarizeYear: vi.fn() } }));
vi.mock("../organization/organization-seat.service", () => ({ organizationSeatService: { getUsage: vi.fn() } }));
vi.mock("../plan/plan.repository", () => ({ planRepository: { findByCode: vi.fn() } }));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn(), list: vi.fn() } }));
vi.mock("../platform-admin/platform-admin-credits.service", () => ({ platformAdminCreditsService: { getSummary: vi.fn() } }));
vi.mock("../usage/usage.service", () => ({ usageService: { getOrgUsageSummary: vi.fn() } }));
vi.mock("./billing-sync.service", () => ({
  hasLiveSubscription: (a: { status: string; stripeSubscriptionId: string | null }) => a.stripeSubscriptionId !== null && a.status !== "canceled" && a.status !== "none",
}));
vi.mock("./stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));

import { isBillingConfigured } from "../../config/stripe";
import { organizationSeatService } from "../organization/organization-seat.service";
import { planRepository } from "../plan/plan.repository";
import { planService } from "../plan/plan.service";
import { platformAdminCreditsService } from "../platform-admin/platform-admin-credits.service";
import { usageService } from "../usage/usage.service";
import { billingRepository } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { getBillingGateway } from "./stripe/billing-gateway";
import { currentPriceId } from "./billing-price";
import { billingService } from "./billing.service";

const NOW = new Date("2026-12-18T10:00:00Z");

const plan = {
  code: "growth", name: "Growth", tagline: "For teams", priceCents: 9900, priceCentsYearly: 99000, currency: "gbp", seatLimit: 5, branchLimit: 2,
  allowances: { whatsappMonthly: 1000, smsMonthly: 500 }, stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y",
};

function account(over: Record<string, unknown> = {}) {
  return {
    orgId: "o1", billingMode: "manual", stripeCustomerId: null, stripeSubscriptionId: null, status: "none", planCode: null, interval: null,
    currentPeriodEnd: null, cancelAtPeriodEnd: false, pauseResumesAt: null, pendingPlanCode: null, pendingInterval: null, pendingEffectiveAt: null,
    defaultPaymentMethodType: null, defaultPaymentMethodLabel: null, lockedAt: null, companyName: null, addressLine1: null, addressLine2: null,
    city: null, postalCode: null, country: "GB", vatNumber: null, invoiceEmails: [], poNumber: null, ...over,
  };
}

const gateway = { previewInvoice: vi.fn(), previewRenewal: vi.fn(), getCustomerCreditCents: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(isBillingConfigured).mockReturnValue(true);
  vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({ name: "Tinas Travel", settings: {}, createdAt: new Date("2024-03-01T00:00:00Z") });
  vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
  vi.mocked(planService.getOrgPlan).mockResolvedValue(plan as never);
  vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 3, limit: 5, activeMembers: 2, pendingInvites: 1, available: 2 });
  vi.mocked(billingInvoiceRepository.summarizeYear).mockResolvedValue({ paidCents: 118800, paidCount: 11, unpaidCount: 0 });
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
});

describe("currentPriceId", () => {
  it("picks the yearly price for a yearly subscriber and the monthly one otherwise", () => {
    expect(currentPriceId(plan, { interval: "year" })).toBe("price_y");
    expect(currentPriceId(plan, { interval: "month" })).toBe("price_m");
    expect(currentPriceId(plan, { interval: null })).toBe("price_m");
  });
});

describe("billingService.getOverview: action flags", () => {
  it("hasSubscription follows a live subscription; viewOnly follows the caller (a Super Admin signed in as the agency)", async () => {
    const none = await billingService.getOverview("o1", NOW);
    expect(none).toMatchObject({ hasSubscription: false, viewOnly: false });
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "stripe", status: "active", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1" }) as never);
    gateway.previewRenewal.mockResolvedValue({ amountDueCents: 1, currency: "gbp" });
    gateway.getCustomerCreditCents.mockResolvedValue(0);
    const live = await billingService.getOverview("o1", NOW, true);
    expect(live).toMatchObject({ hasSubscription: true, viewOnly: true });
  });
});

describe("billingService.getOverview", () => {
  it("a manual-mode agency gets local data only and Stripe is never touched", async () => {
    const o = await billingService.getOverview("o1", NOW);
    expect(getBillingGateway).not.toHaveBeenCalled();
    expect(o).toMatchObject({
      configured: true, billingMode: "manual", status: "none", orgName: "Tinas Travel", nextPayment: null, creditCents: null,
      seats: { used: 3, limit: 5 }, spent: { year: 2026, totalCents: 118800, invoiceCount: 11, allPaid: true },
      plan: { code: "growth", name: "Growth", priceCentsMonthly: 9900, priceCentsYearly: 99000, interval: "month" },
      locked: false, pausedUntil: null, pendingChange: null, paymentMethod: null,
    });
    expect(o.memberSince).toBe("2024-03-01T00:00:00.000Z");
  });

  it("an unconfigured server never calls Stripe, even for a Stripe-mode agency; local data still comes back", async () => {
    vi.mocked(isBillingConfigured).mockReturnValue(false);
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "stripe", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }) as never);
    const o = await billingService.getOverview("o1", NOW);
    expect(getBillingGateway).not.toHaveBeenCalled();
    expect(o).toMatchObject({ configured: false, billingMode: "stripe", status: "active", nextPayment: null, creditCents: null });
  });

  it("a live Stripe agency gets the renewal preview, the credit, the payment method label and its billing details", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(
      account({
        billingMode: "stripe", status: "active", interval: "year", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1",
        currentPeriodEnd: new Date("2027-01-01T00:00:00Z"), defaultPaymentMethodType: "card", defaultPaymentMethodLabel: "Visa ending 4242",
        companyName: "Tinas Travel Ltd", invoiceEmails: ["accounts@tinas.test"],
      }) as never,
    );
    gateway.previewRenewal.mockResolvedValue({ currency: "gbp", amountDueCents: 118800, totalCents: 118800, subtotalCents: 99000, totalExcludingTaxCents: 99000, taxCents: 19800, lines: [] });
    gateway.getCustomerCreditCents.mockResolvedValue(2500);
    const o = await billingService.getOverview("o1", NOW);
    // Stripe's own next invoice: no price is named, so a grandfathered price, a discount or a pending downgrade is honest.
    expect(gateway.previewRenewal).toHaveBeenCalledWith({ customerId: "cus_1", subscriptionId: "sub_1" });
    expect(gateway.previewInvoice).not.toHaveBeenCalled();
    expect(o.nextPayment).toEqual({ amountCents: 118800, currency: "gbp", date: "2027-01-01T00:00:00.000Z" });
    expect(o.creditCents).toBe(2500);
    expect(o.paymentMethod).toEqual({ type: "card", label: "Visa ending 4242" });
    expect(o.billingDetails).toMatchObject({ companyName: "Tinas Travel Ltd", invoiceEmails: ["accounts@tinas.test"], country: "GB" });
  });

  it("a Stripe error leaves next payment and credit null instead of failing the page", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "stripe", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }) as never);
    gateway.previewRenewal.mockRejectedValue(new Error("stripe down"));
    gateway.getCustomerCreditCents.mockRejectedValue(new Error("stripe down"));
    const o = await billingService.getOverview("o1", NOW);
    expect(o.nextPayment).toBeNull();
    expect(o.creditCents).toBeNull();
  });

  it("no renewal preview while the plan is set to cancel or is paused", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(
      account({ billingMode: "stripe", status: "active", cancelAtPeriodEnd: true, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }) as never,
    );
    gateway.getCustomerCreditCents.mockResolvedValue(0);
    const cancelling = await billingService.getOverview("o1", NOW);
    expect(gateway.previewRenewal).not.toHaveBeenCalled();
    expect(cancelling).toMatchObject({ nextPayment: null, cancelAtPeriodEnd: true });

    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(
      account({ billingMode: "stripe", status: "paused", pauseResumesAt: new Date("2027-02-01T00:00:00Z"), lockedAt: new Date(), stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }) as never,
    );
    const paused = await billingService.getOverview("o1", NOW);
    expect(paused).toMatchObject({ nextPayment: null, pausedUntil: "2027-02-01T00:00:00.000Z", locked: true });
  });

  it("shows a scheduled plan change with the plan's name", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(
      account({ billingMode: "stripe", status: "active", pendingPlanCode: "starter", pendingInterval: "month", pendingEffectiveAt: new Date("2027-01-01T00:00:00Z") }) as never,
    );
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "starter", name: "Starter" } as never);
    const o = await billingService.getOverview("o1", NOW);
    expect(o.pendingChange).toEqual({ planCode: "starter", planName: "Starter", interval: "month", effectiveAt: "2027-01-01T00:00:00.000Z" });
  });

  it("marks the year as not all paid when an invoice is still open", async () => {
    vi.mocked(billingInvoiceRepository.summarizeYear).mockResolvedValue({ paidCents: 1000, paidCount: 1, unpaidCount: 1 });
    expect((await billingService.getOverview("o1", NOW)).spent.allPaid).toBe(false);
  });

  it("copies the old settings.billing contact into an account that has no details yet", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({
      name: "Tinas Travel", createdAt: null,
      settings: { billing: { companyName: " Tinas Travel Ltd ", addressLine1: "1 High St", city: "Leeds", postalCode: "LS1 1AA", vatNumber: "GB123", contactEmail: "a@b.test", country: "United Kingdom" } },
    });
    vi.mocked(billingRepository.update).mockResolvedValue(account({ companyName: "Tinas Travel Ltd", addressLine1: "1 High St", invoiceEmails: ["a@b.test"] }) as never);
    const o = await billingService.getOverview("o1", NOW);
    expect(billingRepository.update).toHaveBeenCalledWith("o1", {
      companyName: "Tinas Travel Ltd", addressLine1: "1 High St", addressLine2: null, city: "Leeds", postalCode: "LS1 1AA", vatNumber: "GB123", invoiceEmails: ["a@b.test"],
    });
    expect(o.billingDetails.companyName).toBe("Tinas Travel Ltd");
  });

  it("a Super Admin looking in (view only) sees the old contact but nothing is saved on the agency's behalf", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({
      name: "Tinas Travel", createdAt: null,
      settings: { billing: { companyName: "Tinas Travel Ltd", addressLine1: "1 High St", city: "Leeds", postalCode: "LS1 1AA", contactEmail: "a@b.test" } },
    });
    const o = await billingService.getOverview("o1", NOW, true);
    expect(billingRepository.update).not.toHaveBeenCalled();
    expect(o.billingDetails).toMatchObject({ companyName: "Tinas Travel Ltd", addressLine1: "1 High St", invoiceEmails: ["a@b.test"] });
  });

  it("does not copy when the account already has details, or when there is nothing to copy", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({ name: "T", createdAt: null, settings: { billing: { companyName: "Old" } } });
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ companyName: "Already set" }) as never);
    await billingService.getOverview("o1", NOW);
    expect(billingRepository.update).not.toHaveBeenCalled();

    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({ name: "T", createdAt: null, settings: { billing: {} } });
    await billingService.getOverview("o1", NOW);
    expect(billingRepository.update).not.toHaveBeenCalled();
  });

  it("404 for an agency that does not exist", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue(null);
    await expect(billingService.getOverview("nope", NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("billingService.getUsage", () => {
  it("returns exactly the three metered rows: Users, WhatsApp messages, Texts", async () => {
    vi.mocked(usageService.getOrgUsageSummary).mockResolvedValue({ sendseven: { sentCount: 620 }, limits: { monthlySendsevenMsgLimit: 1500 } } as never);
    vi.mocked(platformAdminCreditsService.getSummary).mockResolvedValue({ currentPeriod: { creditsUsed: 214, allowance: 500 } } as never);
    const usage = await billingService.getUsage("o1");
    expect(usage.rows).toEqual([
      { key: "users", label: "Users", used: 3, limit: 5 },
      { key: "whatsapp", label: "WhatsApp messages", used: 620, limit: 1500 },
      { key: "sms", label: "Texts", used: 214, limit: 500 },
    ]);
  });

  it("falls back to the plan's WhatsApp allowance when the agency has no limit row, and to no limit when neither exists", async () => {
    vi.mocked(usageService.getOrgUsageSummary).mockResolvedValue({ sendseven: { sentCount: 5 }, limits: null } as never);
    vi.mocked(platformAdminCreditsService.getSummary).mockResolvedValue({ currentPeriod: { creditsUsed: 0, allowance: 100 } } as never);
    expect((await billingService.getUsage("o1")).rows[1]).toMatchObject({ limit: 1000 });
    vi.mocked(planService.getOrgPlan).mockResolvedValue({ ...plan, allowances: {} } as never);
    expect((await billingService.getUsage("o1")).rows[1]).toMatchObject({ limit: null });
  });
});

describe("billingService.listPlans", () => {
  it("lists the plans for the caller's agency", async () => {
    vi.mocked(planService.list).mockResolvedValue([{ code: "growth" }] as never);
    expect(await billingService.listPlans("o1")).toEqual([{ code: "growth" }]);
    expect(planService.list).toHaveBeenCalledWith("o1");
  });
});
