import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../config/stripe", () => ({ isBillingConfigured: vi.fn() }));
vi.mock("../../../services/email-provider", () => ({ getEmailProvider: vi.fn() }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { write: vi.fn() } }));
vi.mock("../branch/branch.repository", () => ({ branchRepository: { countByOrg: vi.fn() } }));
vi.mock("../organization/organization-seat.service", () => ({ organizationSeatService: { getUsage: vi.fn() } }));
vi.mock("../plan/plan.repository", () => ({ planRepository: { findByCode: vi.fn() } }));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("./billing.repository", () => ({ billingRepository: { withOrgLock: vi.fn(), getOrCreate: vi.fn(), update: vi.fn(), findOrganizationProfile: vi.fn() } }));
vi.mock("./billing.service", () => ({ toBillingDetails: (a: Record<string, unknown>) => ({ companyName: a.companyName, vatNumber: a.vatNumber, invoiceEmails: a.invoiceEmails, poNumber: a.poNumber }) }));
vi.mock("./billing-invoice.repository", () => ({ billingInvoiceRepository: { findByOrgAndId: vi.fn() } }));
vi.mock("./billing-sync.service", () => ({
  billingSyncService: { applySubscriptionState: vi.fn(), clearSchedule: vi.fn(), applyDefaultPaymentMethod: vi.fn() },
  hasLiveSubscription: (a: { status: string; stripeSubscriptionId: string | null }) =>
    a.stripeSubscriptionId !== null && ["trialing", "active", "past_due", "paused", "unpaid"].includes(a.status),
}));
vi.mock("./stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));
vi.mock("./billing-lock.service", () => ({ billingLockService: { invalidate: vi.fn() } }));

import { isBillingConfigured } from "../../config/stripe";
import { getEmailProvider } from "../../../services/email-provider";
import { activityLogService } from "../activity-log/activity-log.service";
import { branchRepository } from "../branch/branch.repository";
import { organizationSeatService } from "../organization/organization-seat.service";
import { planRepository } from "../plan/plan.repository";
import { planService } from "../plan/plan.service";
import { billingRepository } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { billingSyncService } from "./billing-sync.service";
import { getBillingGateway } from "./stripe/billing-gateway";
import { billingLockService } from "./billing-lock.service";
import { billingActionsService, describePromotion } from "./billing-actions.service";

const NOW = new Date("2026-12-18T10:00:00Z");
const ACTOR = { orgId: "o1", userId: "u1" };
const ORIGIN = "http://localhost:5000";

const starter = { code: "starter", name: "Starter", priceCents: 4900, priceCentsYearly: 49000, currency: "gbp", seatLimit: 3, branchLimit: 1, isActive: true, isPublic: true, stripePriceMonthlyId: "price_s_m", stripePriceYearlyId: "price_s_y" };
const growth = { code: "growth", name: "Growth", priceCents: 9900, priceCentsYearly: 99000, currency: "gbp", seatLimit: 10, branchLimit: 3, isActive: true, isPublic: true, stripePriceMonthlyId: "price_g_m", stripePriceYearlyId: "price_g_y" };

function account(over: Record<string, unknown> = {}) {
  return {
    orgId: "o1", billingMode: "stripe", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeScheduleId: null, status: "active", planCode: "starter",
    interval: "month", currentPeriodEnd: new Date("2027-01-18T00:00:00Z"), cancelAtPeriodEnd: false, lastPausedAt: null, pendingPlanCode: null,
    updatedAt: new Date("2026-12-01T00:00:00Z"), invoiceEmails: ["accounts@x.test"], companyName: "Tina Ltd", ...over,
  };
}

const gateway = {
  createCustomer: vi.fn(), createSubscriptionCheckout: vi.fn(), createSetupCheckout: vi.fn(), previewInvoice: vi.fn(), changeSubscriptionNow: vi.fn(),
  scheduleSubscriptionChange: vi.fn(), releaseSchedule: vi.fn(), getSubscription: vi.fn(), listPaymentMethods: vi.fn(), getCustomer: vi.fn(),
  setDefaultPaymentMethod: vi.fn(), updateCustomerDetails: vi.fn(), findPromotionCode: vi.fn(), applyPromotionCode: vi.fn(), pauseCollection: vi.fn(),
  resumeCollection: vi.fn(), setCancelAtPeriodEnd: vi.fn(), getInvoice: vi.fn(),
};
const sub = { id: "sub_1", scheduleId: null };
const send = vi.fn();

function use(acc: Record<string, unknown>) {
  vi.mocked(billingRepository.getOrCreate).mockResolvedValue(acc as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(isBillingConfigured).mockReturnValue(true);
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
  vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_orgId, fn) => fn());
  vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({ name: "Tinas Travel", settings: {}, createdAt: null });
  use(account());
  vi.mocked(planService.getOrgPlan).mockResolvedValue(starter as never);
  vi.mocked(planRepository.findByCode).mockImplementation(async (code) => ({ starter, growth }[code as "starter" | "growth"] ?? null) as never);
  vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 2, limit: 3, activeMembers: 2, pendingInvites: 0, available: 1 });
  vi.mocked(branchRepository.countByOrg).mockResolvedValue(1);
  gateway.getSubscription.mockResolvedValue(sub);
  vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue({ account: account(), matchedPlanCode: "growth", planChanged: true, scheduleSpent: false, seatWarning: null } as never);
  vi.mocked(getEmailProvider).mockReturnValue({ name: "console", send } as never);
});

const growthMonthly = { planCode: "growth", interval: "month" as const };

describe("every change refuses what it must", () => {
  const calls: [string, () => Promise<unknown>][] = [
    ["checkout", () => billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)],
    ["preview", () => billingActionsService.previewPlanChange("o1", growthMonthly, NOW)],
    ["change plan", () => billingActionsService.changePlan(ACTOR, growthMonthly, NOW)],
    ["cancel pending", () => billingActionsService.cancelPendingChange(ACTOR)],
    ["payment method setup", () => billingActionsService.startPaymentMethodSetup(ACTOR, "card", ORIGIN)],
    ["make default", () => billingActionsService.setDefaultPaymentMethod(ACTOR, "pm_1")],
    ["promo", () => billingActionsService.applyPromo(ACTOR, "SAVE")],
    ["pause", () => billingActionsService.pause(ACTOR, NOW)],
    ["resume", () => billingActionsService.resume(ACTOR)],
    ["cancel", () => billingActionsService.cancel(ACTOR)],
    ["undo cancel", () => billingActionsService.undoCancel(ACTOR)],
    ["email invoice", () => billingActionsService.emailInvoice(ACTOR, "inv-1")],
  ];

  it.each(calls)("%s: a manual-mode agency gets 409 BILLING_MANAGED_BY_TRAVANA and Stripe is never written", async (_name, run) => {
    use(account({ billingMode: "manual" }));
    await expect(run()).rejects.toMatchObject({ statusCode: 409, code: "BILLING_MANAGED_BY_TRAVANA" });
    expect(gateway.createCustomer).not.toHaveBeenCalled();
    expect(gateway.changeSubscriptionNow).not.toHaveBeenCalled();
    expect(gateway.pauseCollection).not.toHaveBeenCalled();
    expect(gateway.setCancelAtPeriodEnd).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it.each(calls)("%s: a server with no Stripe key answers 503 BILLING_NOT_CONFIGURED before any work", async (_name, run) => {
    const notConfigured = Object.assign(new Error("not configured"), { statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
    vi.mocked(getBillingGateway).mockRejectedValue(notConfigured);
    await expect(run()).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
    expect(billingRepository.update).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });
});

describe("startCheckout", () => {
  beforeEach(() => {
    use(account({ status: "none", stripeSubscriptionId: null, stripeCustomerId: null }));
    gateway.createCustomer.mockResolvedValue({ id: "cus_new" });
    gateway.createSubscriptionCheckout.mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" });
  });

  it("creates the customer once, a hosted subscription session for card and Direct Debit, and returns the url", async () => {
    const result = await billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN);
    expect(result).toEqual({ url: "https://checkout.stripe.test/cs_1" });
    expect(billingRepository.withOrgLock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(gateway.createCustomer).toHaveBeenCalledWith({ orgId: "o1", name: "Tina Ltd", email: "accounts@x.test" }, { idempotencyKey: "billing:customer:o1" });
    expect(billingRepository.update).toHaveBeenCalledWith("o1", { stripeCustomerId: "cus_new" });
    expect(gateway.createSubscriptionCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "cus_new", orgId: "o1", priceId: "price_g_m", paymentMethodTypes: ["card", "bacs_debit"],
        successUrl: `${ORIGIN}/agency/billing?checkout=success`, cancelUrl: `${ORIGIN}/agency/billing?checkout=cancel`,
      }),
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^billing:checkout:o1:price_g_m:-:/) }),
    );
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1", userId: "u1" }, expect.objectContaining({ action: "billing.checkout.started" }));
  });

  it("reuses the stored customer instead of creating another", async () => {
    use(account({ status: "none", stripeSubscriptionId: null }));
    await billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN);
    expect(gateway.createCustomer).not.toHaveBeenCalled();
    expect(gateway.createSubscriptionCheckout).toHaveBeenCalledWith(expect.objectContaining({ customerId: "cus_1" }), expect.anything());
  });

  it("uses the same idempotency key for the same request twice", async () => {
    await billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN);
    await billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN);
    const keys = gateway.createSubscriptionCheckout.mock.calls.map((c) => (c[1] as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
  });

  it("is refused with 409 while the agency already has a live subscription", async () => {
    use(account());
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_ALREADY_SUBSCRIBED" });
    expect(gateway.createSubscriptionCheckout).not.toHaveBeenCalled();
  });

  it("can start again after a canceled subscription", async () => {
    use(account({ status: "canceled" , stripeSubscriptionId: "sub_old" }));
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).resolves.toEqual({ url: "https://checkout.stripe.test/cs_1" });
  });

  it("refuses a plan that is archived, private or unknown, and a yearly price that does not exist", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValueOnce({ ...growth, isActive: false } as never);
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).rejects.toMatchObject({ code: "BILLING_PLAN_UNAVAILABLE" });
    vi.mocked(planRepository.findByCode).mockResolvedValueOnce({ ...growth, isPublic: false } as never);
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).rejects.toMatchObject({ code: "BILLING_PLAN_UNAVAILABLE" });
    await expect(billingActionsService.startCheckout(ACTOR, { planCode: "nope", interval: "month" }, ORIGIN)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(planRepository.findByCode).mockResolvedValueOnce({ ...growth, priceCentsYearly: null, stripePriceYearlyId: null } as never);
    await expect(billingActionsService.startCheckout(ACTOR, { planCode: "growth", interval: "year" }, ORIGIN)).rejects.toMatchObject({ code: "BILLING_PLAN_NOT_AVAILABLE_FOR_INTERVAL" });
    expect(gateway.createSubscriptionCheckout).not.toHaveBeenCalled();
  });

  it("answers 502 when Stripe gives no page address", async () => {
    gateway.createSubscriptionCheckout.mockResolvedValue({ id: "cs_1", url: null });
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).rejects.toMatchObject({ statusCode: 502 });
  });

  it("an agency over the plan's seat or shop limit cannot check out that plan (same fit rule as a plan change), and no customer or session is created", async () => {
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 7, limit: 10, activeMembers: 7, pendingInvites: 0, available: 3 });
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(2);
    const err = await billingActionsService.startCheckout(ACTOR, { planCode: "starter", interval: "month" }, ORIGIN).catch((e: unknown) => e);
    expect(err).toMatchObject({ statusCode: 409, code: "BILLING_PLAN_BLOCKED" });
    const message = (err as Error).message;
    expect(message).toContain("You have 7 users and Starter includes 3.");
    expect(message).toContain("You have 2 shops and Starter includes 1.");
    expect(message).toContain("Choose a plan that fits your current users and shops, or contact Travana.");
    // The locked owner has no member-removal route, so the message must not tell them to remove people.
    expect(message).not.toMatch(/remove/i);
    expect(gateway.createCustomer).not.toHaveBeenCalled();
    expect(gateway.createSubscriptionCheckout).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it("a plan that fits is still allowed, and a plan with no limits is never blocked", async () => {
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 3, limit: 3, activeMembers: 3, pendingInvites: 0, available: 0 });
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(1);
    expect(await billingActionsService.startCheckout(ACTOR, { planCode: "starter", interval: "month" }, ORIGIN)).toEqual({ url: "https://checkout.stripe.test/cs_1" });
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 50, limit: null, activeMembers: 50, pendingInvites: 0, available: 0 });
    vi.mocked(planRepository.findByCode).mockResolvedValue({ ...growth, seatLimit: null, branchLimit: null } as never);
    await expect(billingActionsService.startCheckout(ACTOR, growthMonthly, ORIGIN)).resolves.toBeTruthy();
  });
});

describe("the access-lock cache is dropped only after the billing transaction commits", () => {
  it("pause: the cache entry is dropped after withOrgLock returned, never inside it", async () => {
    const order: string[] = [];
    vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_orgId, fn) => {
      order.push("lock-start");
      const out = await fn();
      order.push("committed");
      return out;
    });
    vi.mocked(billingLockService.invalidate).mockImplementation(() => {
      order.push("invalidate");
    });
    gateway.pauseCollection.mockResolvedValue(undefined);
    await billingActionsService.pause(ACTOR, NOW);
    expect(order).toEqual(["lock-start", "committed", "invalidate"]);
  });

  it("an action that fails inside the lock does not touch the cache", async () => {
    gateway.pauseCollection.mockRejectedValue(new Error("stripe down"));
    await expect(billingActionsService.pause(ACTOR, NOW)).rejects.toThrow("stripe down");
    expect(billingLockService.invalidate).not.toHaveBeenCalled();
  });
});

describe("previewPlanChange", () => {
  it("an upgrade is immediate and shows today's charge from Stripe's preview, before VAT", async () => {
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 3000, totalExcludingTaxCents: 3000, taxCents: 600, totalCents: 3600, amountDueCents: 3600, currency: "gbp", lines: [] });
    const p = await billingActionsService.previewPlanChange("o1", growthMonthly, NOW);
    expect(gateway.previewInvoice).toHaveBeenCalledWith({ customerId: "cus_1", subscriptionId: "sub_1", newPriceId: "price_g_m" });
    expect(p).toMatchObject({
      direction: "upgrade", timing: "immediate", amountDueTodayCents: 3000, vatTodayCents: 600, payTodayCents: 3600, recurringCents: 9900, blocked: false, blockedReasons: [],
      planName: "Growth", effectiveAt: NOW.toISOString(),
    });
  });

  it("with a discount and account credit: net is after the discount, VAT is on that, and the amount taken is Stripe's amount due", async () => {
    // £50 of proration, 20% promo takes £10 off (net £40), VAT £8 (total £48), £20 credit on the account: £28 is taken.
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 5000, totalExcludingTaxCents: 4000, taxCents: 800, totalCents: 4800, amountDueCents: 2800, currency: "gbp", lines: [] });
    const p = await billingActionsService.previewPlanChange("o1", growthMonthly, NOW);
    expect(p).toMatchObject({ amountDueTodayCents: 4000, vatTodayCents: 800, payTodayCents: 2800 });
  });

  it("credit that covers the whole charge shows nothing taken today", async () => {
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 3000, totalExcludingTaxCents: 3000, taxCents: 600, totalCents: 3600, amountDueCents: 0, currency: "gbp", lines: [] });
    expect((await billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).payTodayCents).toBe(0);
  });

  it("a plan that is set to end cannot be previewed or changed: 409 BILLING_CANCEL_PENDING, nothing written", async () => {
    use(account({ cancelAtPeriodEnd: true }));
    await expect(billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_CANCEL_PENDING" });
    await expect(billingActionsService.changePlan(ACTOR, growthMonthly, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_CANCEL_PENDING", message: expect.stringContaining("Undo the cancellation first") });
    expect(gateway.changeSubscriptionNow).not.toHaveBeenCalled();
    expect(gateway.scheduleSubscriptionChange).not.toHaveBeenCalled();
    expect(gateway.releaseSchedule).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it("direction is judged by what the subscription really pays: a grandfathered £30 on Growth is an upgrade to nothing cheaper, and £120 on Starter is a downgrade", async () => {
    use(account({ planCode: "growth" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    // Catalogue says Growth (£99) -> Starter (£49) is a downgrade; but this agency pays a grandfathered £30 on Growth, so Starter (£49) is dearer.
    gateway.getSubscription.mockResolvedValue({ ...sub, unitAmountCents: 3000 });
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 1900, totalExcludingTaxCents: 1900, taxCents: 380, totalCents: 2280, amountDueCents: 2280, currency: "gbp", lines: [] });
    const dearer = await billingActionsService.previewPlanChange("o1", { planCode: "starter", interval: "month" }, NOW);
    expect(dearer).toMatchObject({ direction: "upgrade", timing: "immediate" });
    // And the other way: paying a catalogue-beating £120 on Starter makes Growth (£99) a downgrade, taking effect at renewal.
    use(account({ planCode: "starter" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(starter as never);
    gateway.getSubscription.mockResolvedValue({ ...sub, unitAmountCents: 12000 });
    const cheaper = await billingActionsService.previewPlanChange("o1", growthMonthly, NOW);
    expect(cheaper).toMatchObject({ direction: "downgrade", timing: "renewal" });
  });

  it("without a price amount from Stripe it falls back to the catalogue price of the current plan", async () => {
    gateway.getSubscription.mockResolvedValue({ ...sub, unitAmountCents: null });
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 3000, totalExcludingTaxCents: 3000, taxCents: 600, totalCents: 3600, amountDueCents: 3600, currency: "gbp", lines: [] });
    expect(await billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).toMatchObject({ direction: "upgrade" });
  });

  it("a downgrade is at renewal, costs nothing today and does not ask Stripe for a preview", async () => {
    use(account({ planCode: "growth" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    const p = await billingActionsService.previewPlanChange("o1", { planCode: "starter", interval: "month" }, NOW);
    expect(gateway.previewInvoice).not.toHaveBeenCalled();
    expect(p).toMatchObject({ direction: "downgrade", timing: "renewal", amountDueTodayCents: 0, recurringCents: 4900, effectiveAt: "2027-01-18T00:00:00.000Z", blocked: false });
  });

  it("monthly -> yearly on the same plan is immediate, yearly -> monthly at renewal", async () => {
    gateway.previewInvoice.mockResolvedValue({ subtotalCents: 90000, taxCents: 18000, totalCents: 108000, amountDueCents: 108000, currency: "gbp", lines: [] });
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    use(account({ planCode: "growth" }));
    expect(await billingActionsService.previewPlanChange("o1", { planCode: "growth", interval: "year" }, NOW)).toMatchObject({ direction: "cycle_change", timing: "immediate", recurringCents: 99000 });
    use(account({ planCode: "growth", interval: "year" }));
    expect(await billingActionsService.previewPlanChange("o1", { planCode: "growth", interval: "month" }, NOW)).toMatchObject({ direction: "cycle_change", timing: "renewal" });
  });

  it("reports a block (and skips Stripe) when users or branches are over the target's limits", async () => {
    use(account({ planCode: "growth" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 7, limit: 10, activeMembers: 7, pendingInvites: 0, available: 3 });
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(2);
    const p = await billingActionsService.previewPlanChange("o1", { planCode: "starter", interval: "month" }, NOW);
    expect(p.blocked).toBe(true);
    expect(p.blockedReasons).toEqual([
      "You have 7 users and Starter includes 3. Remove 4 users first.",
      "You have 2 branches and Starter includes 1. Remove 1 branch first.",
    ]);
    expect(gateway.previewInvoice).not.toHaveBeenCalled();
  });

  it("the same plan and interval is 409 unchanged; no subscription, past due and paused are 409 too", async () => {
    await expect(billingActionsService.previewPlanChange("o1", { planCode: "starter", interval: "month" }, NOW)).rejects.toMatchObject({ code: "BILLING_PLAN_UNCHANGED" });
    use(account({ status: "none", stripeSubscriptionId: null }));
    await expect(billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).rejects.toMatchObject({ code: "BILLING_NO_SUBSCRIPTION" });
    use(account({ status: "past_due" }));
    await expect(billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).rejects.toMatchObject({ code: "BILLING_PAYMENT_OVERDUE" });
    use(account({ status: "paused" }));
    await expect(billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).rejects.toMatchObject({ code: "BILLING_PLAN_PAUSED" });
  });

  it("an archived or private plan cannot be chosen", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ ...growth, isPublic: false } as never);
    await expect(billingActionsService.previewPlanChange("o1", growthMonthly, NOW)).rejects.toMatchObject({ code: "BILLING_PLAN_UNAVAILABLE" });
  });
});

describe("changePlan", () => {
  it("an upgrade swaps the plan now inside the agency lock, then re-reads and applies the subscription", async () => {
    const result = await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    expect(billingRepository.withOrgLock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(gateway.changeSubscriptionNow).toHaveBeenCalledWith(
      { subscriptionId: "sub_1", newPriceId: "price_g_m" },
      { idempotencyKey: `billing:plan-now:o1:sub_1:price_g_m:${new Date("2026-12-01T00:00:00Z").getTime()}` },
    );
    expect(gateway.scheduleSubscriptionChange).not.toHaveBeenCalled();
    expect(gateway.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalledWith("o1", sub);
    expect(result).toEqual({ planCode: "growth", planName: "Growth", interval: "month", timing: "immediate", effectiveAt: NOW.toISOString() });
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1", userId: "u1" }, expect.objectContaining({ action: "billing.plan.changed", entityType: "billing" }));
  });

  it("the Stripe write happens before the lock is released (it is inside the lock callback)", async () => {
    const order: string[] = [];
    vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_o, fn) => {
      order.push("lock");
      const r = await fn();
      order.push("unlock");
      return r;
    });
    gateway.changeSubscriptionNow.mockImplementation(async () => {
      order.push("stripe");
    });
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    expect(order).toEqual(["lock", "stripe", "unlock"]);
  });

  it("a downgrade is scheduled for renewal through a subscription schedule", async () => {
    use(account({ planCode: "growth" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    const result = await billingActionsService.changePlan(ACTOR, { planCode: "starter", interval: "month" }, NOW);
    expect(gateway.scheduleSubscriptionChange).toHaveBeenCalledWith({ subscriptionId: "sub_1", newPriceId: "price_s_m" }, expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:plan-schedule:o1:sub_1:price_s_m:") }));
    expect(gateway.changeSubscriptionNow).not.toHaveBeenCalled();
    expect(result).toMatchObject({ timing: "renewal", effectiveAt: "2027-01-18T00:00:00.000Z" });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.plan.scheduled" }));
  });

  it("is blocked with 409 and the reasons when seats or branches are over the new plan's limits; Stripe is not touched", async () => {
    use(account({ planCode: "growth" }));
    vi.mocked(planService.getOrgPlan).mockResolvedValue(growth as never);
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ used: 5, limit: 10, activeMembers: 5, pendingInvites: 0, available: 5 });
    await expect(billingActionsService.changePlan(ACTOR, { planCode: "starter", interval: "month" }, NOW)).rejects.toMatchObject({
      statusCode: 409,
      code: "BILLING_PLAN_BLOCKED",
      details: { reasons: ["You have 5 users and Starter includes 3. Remove 2 users first."] },
    });
    expect(gateway.scheduleSubscriptionChange).not.toHaveBeenCalled();
    expect(gateway.changeSubscriptionNow).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it("lets a scheduled change go before swapping the plan now", async () => {
    use(account({ stripeScheduleId: "sched_1", pendingPlanCode: "starter" }));
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    expect(gateway.releaseSchedule).toHaveBeenCalledWith("sched_1", { idempotencyKey: "billing:plan-release:o1:sched_1" });
    expect(gateway.releaseSchedule.mock.invocationCallOrder[0]).toBeLessThan(gateway.changeSubscriptionNow.mock.invocationCallOrder[0]!);
  });

  it("the same state gives the same idempotency key, and a later state a different one", async () => {
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    use(account({ updatedAt: new Date("2026-12-02T00:00:00Z") }));
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    const keys = gateway.changeSubscriptionNow.mock.calls.map((c) => (c[1] as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("releases a spent schedule after applying (the sync reports it)", async () => {
    gateway.getSubscription.mockResolvedValue({ id: "sub_1", scheduleId: "sched_old" });
    vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue({ scheduleSpent: true } as never);
    await billingActionsService.changePlan(ACTOR, growthMonthly, NOW);
    expect(gateway.releaseSchedule).toHaveBeenCalledWith("sched_old");
    expect(billingSyncService.clearSchedule).toHaveBeenCalledWith("o1");
  });

  it("a declined payment error from Stripe is passed on and nothing is logged", async () => {
    gateway.changeSubscriptionNow.mockRejectedValue(Object.assign(new Error("declined"), { statusCode: 402, code: "BILLING_PAYMENT_FAILED" }));
    await expect(billingActionsService.changePlan(ACTOR, growthMonthly, NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(activityLogService.write).not.toHaveBeenCalled();
  });
});

describe("cancelPendingChange", () => {
  it("releases the schedule, re-reads the subscription and clears the pending fields", async () => {
    use(account({ stripeScheduleId: "sched_1", pendingPlanCode: "starter" }));
    await billingActionsService.cancelPendingChange(ACTOR);
    expect(gateway.releaseSchedule).toHaveBeenCalledWith("sched_1", { idempotencyKey: "billing:plan-pending-cancel:o1:sched_1" });
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalledWith("o1", sub);
    expect(billingSyncService.clearSchedule).toHaveBeenCalledWith("o1");
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.plan.schedule_canceled" }));
  });

  it("is 409 when nothing is scheduled", async () => {
    await expect(billingActionsService.cancelPendingChange(ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_PENDING_CHANGE" });
    expect(gateway.releaseSchedule).not.toHaveBeenCalled();
  });
});

describe("payment methods", () => {
  const visa = { id: "pm_1", type: "card", label: "Visa ending 4242", customerId: "cus_1" };
  const dd = { id: "pm_2", type: "bacs_debit", label: "Bacs Direct Debit ending 1234", customerId: "cus_1" };

  it("lists only the agency's own methods and marks the customer's default", async () => {
    gateway.listPaymentMethods.mockResolvedValue([visa, dd, { id: "pm_other", type: "card", label: "Other", customerId: "cus_other" }]);
    gateway.getCustomer.mockResolvedValue({ defaultPaymentMethodId: "pm_2" });
    expect(await billingActionsService.listPaymentMethods("o1")).toEqual([
      { id: "pm_1", type: "card", label: "Visa ending 4242", isDefault: false },
      { id: "pm_2", type: "bacs_debit", label: "Bacs Direct Debit ending 1234", isDefault: true },
    ]);
  });

  it("lists nothing, and never calls Stripe, for a manual agency or one without a customer", async () => {
    use(account({ billingMode: "manual" }));
    expect(await billingActionsService.listPaymentMethods("o1")).toEqual([]);
    use(account({ stripeCustomerId: null }));
    expect(await billingActionsService.listPaymentMethods("o1")).toEqual([]);
    expect(gateway.listPaymentMethods).not.toHaveBeenCalled();
  });

  it("setup opens a Checkout in setup mode for the chosen type, creating the customer when there is none", async () => {
    use(account({ stripeCustomerId: null, status: "none", stripeSubscriptionId: null }));
    gateway.createCustomer.mockResolvedValue({ id: "cus_new" });
    gateway.createSetupCheckout.mockResolvedValue({ id: "cs_2", url: "https://checkout.stripe.test/cs_2" });
    const r = await billingActionsService.startPaymentMethodSetup(ACTOR, "bacs_debit", ORIGIN);
    expect(r).toEqual({ url: "https://checkout.stripe.test/cs_2" });
    expect(gateway.createSetupCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "cus_new", paymentMethodTypes: ["bacs_debit"], successUrl: `${ORIGIN}/agency/billing?setup=success` }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:setup:o1:bacs_debit:") }),
    );
  });

  it("make default sets it at Stripe and mirrors the label through the sync", async () => {
    gateway.listPaymentMethods.mockResolvedValue([visa, dd]);
    const r = await billingActionsService.setDefaultPaymentMethod(ACTOR, "pm_2");
    expect(r).toEqual({ label: "Bacs Direct Debit ending 1234" });
    expect(gateway.setDefaultPaymentMethod).toHaveBeenCalledWith(
      { customerId: "cus_1", paymentMethodId: "pm_2", subscriptionId: "sub_1" },
      expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:default-method:o1:pm_2:") }),
    );
    expect(billingSyncService.applyDefaultPaymentMethod).toHaveBeenCalledWith("o1", { type: "bacs_debit", label: "Bacs Direct Debit ending 1234" });
  });

  it("refuses a payment method that is not listed under the agency's own customer (404), whoever's it is", async () => {
    gateway.listPaymentMethods.mockResolvedValue([visa]);
    await expect(billingActionsService.setDefaultPaymentMethod(ACTOR, "pm_foreign")).rejects.toMatchObject({ statusCode: 404, code: "BILLING_PAYMENT_METHOD_NOT_FOUND" });
    // Listed, but reporting another customer: still refused.
    gateway.listPaymentMethods.mockResolvedValue([{ ...visa, id: "pm_9", customerId: "cus_other" }]);
    await expect(billingActionsService.setDefaultPaymentMethod(ACTOR, "pm_9")).rejects.toMatchObject({ statusCode: 404 });
    expect(gateway.setDefaultPaymentMethod).not.toHaveBeenCalled();
    expect(billingSyncService.applyDefaultPaymentMethod).not.toHaveBeenCalled();
  });

  it("make default without a customer is 404", async () => {
    use(account({ stripeCustomerId: null }));
    await expect(billingActionsService.setDefaultPaymentMethod(ACTOR, "pm_1")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("saveDetails", () => {
  const input = {
    companyName: " Tina Ltd ", addressLine1: "1 High St", addressLine2: "", city: "Leeds", postalCode: "LS1 1AA", country: "gb",
    vatNumber: "gb 123 456 789", invoiceEmails: ["a@x.test", "b@x.test"], poNumber: " PO-7 ",
  };

  it("saves cleaned values locally and pushes them to Stripe when the agency has a customer", async () => {
    vi.mocked(billingRepository.update).mockImplementation(async (_o, patch) => ({ ...account(), ...patch }) as never);
    const saved = await billingActionsService.saveDetails(ACTOR, input);
    expect(billingRepository.update).toHaveBeenCalledWith("o1", {
      companyName: "Tina Ltd", addressLine1: "1 High St", addressLine2: null, city: "Leeds", postalCode: "LS1 1AA", country: "GB",
      vatNumber: "GB123456789", invoiceEmails: ["a@x.test", "b@x.test"], poNumber: "PO-7",
    });
    expect(gateway.updateCustomerDetails).toHaveBeenCalledWith(
      "cus_1",
      expect.objectContaining({ name: "Tina Ltd", email: "a@x.test", country: "GB", vatNumber: "GB123456789", poNumber: "PO-7", addressLine2: null }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:details:o1:") }),
    );
    expect(saved).toMatchObject({ companyName: "Tina Ltd", vatNumber: "GB123456789" });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.details.updated" }));
  });

  it("a manual-mode agency without a customer saves locally and never calls Stripe", async () => {
    use(account({ billingMode: "manual", stripeCustomerId: null }));
    vi.mocked(billingRepository.update).mockImplementation(async (_o, patch) => ({ ...account(), ...patch }) as never);
    await billingActionsService.saveDetails(ACTOR, { ...input, vatNumber: null, poNumber: undefined });
    expect(billingRepository.update).toHaveBeenCalledWith("o1", expect.objectContaining({ vatNumber: null, poNumber: null }));
    expect(gateway.updateCustomerDetails).not.toHaveBeenCalled();
  });

  it("on a server with no Stripe key the details are still saved locally (no 503)", async () => {
    vi.mocked(isBillingConfigured).mockReturnValue(false);
    vi.mocked(billingRepository.update).mockImplementation(async (_o, patch) => ({ ...account(), ...patch }) as never);
    await expect(billingActionsService.saveDetails(ACTOR, input)).resolves.toBeTruthy();
    expect(getBillingGateway).not.toHaveBeenCalled();
    expect(gateway.updateCustomerDetails).not.toHaveBeenCalled();
  });

  it("when Stripe refuses the push the error goes out of the lock so the local save is rolled back", async () => {
    vi.mocked(billingRepository.update).mockImplementation(async (_o, patch) => ({ ...account(), ...patch }) as never);
    gateway.updateCustomerDetails.mockRejectedValue(new Error("stripe down"));
    await expect(billingActionsService.saveDetails(ACTOR, input)).rejects.toThrow("stripe down");
    expect(activityLogService.write).not.toHaveBeenCalled();
  });
});

describe("applyPromo", () => {
  const promo = { id: "promo_1", code: "SAVE10", active: true, percentOff: 10, amountOffCents: null, name: "10% off" };

  it("a valid code is applied to the subscription and described", async () => {
    gateway.findPromotionCode.mockResolvedValue(promo);
    const r = await billingActionsService.applyPromo(ACTOR, " save10 ");
    expect(gateway.findPromotionCode).toHaveBeenCalledWith("save10");
    expect(gateway.applyPromotionCode).toHaveBeenCalledWith(
      { subscriptionId: "sub_1", promotionCodeId: "promo_1" },
      expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:promo:o1:sub_1:promo_1:") }),
    );
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalled();
    expect(r).toEqual({ description: "10% off" });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.promo.applied" }));
  });

  it("an unknown code and an inactive code are a friendly 400", async () => {
    gateway.findPromotionCode.mockResolvedValue(null);
    await expect(billingActionsService.applyPromo(ACTOR, "NOPE")).rejects.toMatchObject({ statusCode: 400, code: "BILLING_PROMO_INVALID", message: "That code isn’t valid. Check it and try again." });
    gateway.findPromotionCode.mockResolvedValue({ ...promo, active: false });
    await expect(billingActionsService.applyPromo(ACTOR, "SAVE10")).rejects.toMatchObject({ statusCode: 400, code: "BILLING_PROMO_INVALID" });
    expect(gateway.applyPromotionCode).not.toHaveBeenCalled();
  });

  it("with no subscription it is 409 'choose a plan first' and Stripe is not asked about the code", async () => {
    use(account({ status: "none", stripeSubscriptionId: null }));
    await expect(billingActionsService.applyPromo(ACTOR, "SAVE10")).rejects.toMatchObject({ statusCode: 409, code: "BILLING_PROMO_NEEDS_PLAN" });
    expect(gateway.findPromotionCode).not.toHaveBeenCalled();
  });
});

describe("describePromotion", () => {
  it("says percentages, amounts and falls back to the name or code", () => {
    expect(describePromotion({ percentOff: 25, amountOffCents: null, name: null, code: "A" })).toBe("25% off");
    expect(describePromotion({ percentOff: 12.5, amountOffCents: null, name: null, code: "A" })).toBe("12.5% off");
    expect(describePromotion({ percentOff: null, amountOffCents: 500, name: null, code: "A" })).toBe("£5 off");
    expect(describePromotion({ percentOff: null, amountOffCents: 550, name: null, code: "A" })).toBe("£5.50 off");
    expect(describePromotion({ percentOff: null, amountOffCents: null, name: "Launch deal", code: "A" })).toBe("Launch deal");
    expect(describePromotion({ percentOff: null, amountOffCents: null, name: null, code: "ABC" })).toBe("ABC");
  });
});

describe("pause and resume", () => {
  it("pauses collection until the start of the day one month on, and applies the subscription", async () => {
    const r = await billingActionsService.pause(ACTOR, NOW);
    expect(gateway.pauseCollection).toHaveBeenCalledWith(
      { subscriptionId: "sub_1", resumesAt: new Date("2027-01-18T00:00:00.000Z") },
      expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:pause:o1:sub_1:2027-01-18:") }),
    );
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalled();
    expect(r).toEqual({ resumesAt: "2027-01-18T00:00:00.000Z" });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.subscription.paused" }));
  });

  it("is allowed once every 12 months: refused 6 months after the last pause, allowed after 13", async () => {
    use(account({ lastPausedAt: new Date("2026-06-18T10:00:00Z") }));
    await expect(billingActionsService.pause(ACTOR, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_PAUSE_LIMIT" });
    expect(gateway.pauseCollection).not.toHaveBeenCalled();
    use(account({ lastPausedAt: new Date("2025-11-18T10:00:00Z") }));
    await expect(billingActionsService.pause(ACTOR, NOW)).resolves.toBeTruthy();
  });

  it("is refused while past due, unpaid, canceled, already paused, without a subscription, or with a cancellation pending", async () => {
    for (const status of ["past_due", "unpaid", "paused"]) {
      use(account({ status }));
      await expect(billingActionsService.pause(ACTOR, NOW), status).rejects.toMatchObject({ statusCode: 409 });
    }
    use(account({ status: "canceled" }));
    await expect(billingActionsService.pause(ACTOR, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_SUBSCRIPTION" });
    use(account({ status: "none", stripeSubscriptionId: null }));
    await expect(billingActionsService.pause(ACTOR, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_SUBSCRIPTION" });
    use(account({ cancelAtPeriodEnd: true }));
    await expect(billingActionsService.pause(ACTOR, NOW)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_CANCEL_PENDING" });
    expect(gateway.pauseCollection).not.toHaveBeenCalled();
  });

  it("resume works only while paused", async () => {
    use(account({ status: "paused" }));
    await billingActionsService.resume(ACTOR);
    expect(gateway.resumeCollection).toHaveBeenCalledWith("sub_1", expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:resume:o1:sub_1:") }));
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.subscription.resumed" }));
    use(account({ status: "active" }));
    await expect(billingActionsService.resume(ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NOT_PAUSED" });
  });
});

describe("cancel and undo", () => {
  it("cancel sets cancel at period end, applies the subscription and returns when it ends", async () => {
    const r = await billingActionsService.cancel(ACTOR);
    expect(gateway.setCancelAtPeriodEnd).toHaveBeenCalledWith("sub_1", true, expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:cancel:o1:sub_1:") }));
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalled();
    expect(r).toEqual({ endsAt: "2027-01-18T00:00:00.000Z" });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.subscription.cancel_scheduled" }));
  });

  it("cancel drops a scheduled plan change first (a held plan cannot also be set to end)", async () => {
    use(account({ stripeScheduleId: "sched_1", pendingPlanCode: "starter" }));
    await billingActionsService.cancel(ACTOR);
    expect(gateway.releaseSchedule.mock.invocationCallOrder[0]).toBeLessThan(gateway.setCancelAtPeriodEnd.mock.invocationCallOrder[0]!);
    expect(billingSyncService.clearSchedule).toHaveBeenCalledWith("o1");
  });

  it("cancel twice is 409, and without a subscription is 409", async () => {
    use(account({ cancelAtPeriodEnd: true }));
    await expect(billingActionsService.cancel(ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_CANCEL_PENDING" });
    use(account({ status: "canceled" }));
    await expect(billingActionsService.cancel(ACTOR)).rejects.toMatchObject({ code: "BILLING_NO_SUBSCRIPTION" });
  });

  it("undo clears it, and is 409 when nothing is pending", async () => {
    use(account({ cancelAtPeriodEnd: true }));
    await billingActionsService.undoCancel(ACTOR);
    expect(gateway.setCancelAtPeriodEnd).toHaveBeenCalledWith("sub_1", false, expect.objectContaining({ idempotencyKey: expect.stringContaining("billing:cancel-undo:o1:sub_1:") }));
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.subscription.cancel_undone" }));
    use(account());
    await expect(billingActionsService.undoCancel(ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NOT_CANCELING" });
  });
});

describe("emailInvoice", () => {
  const row = { id: "inv-1", stripeInvoiceId: "in_1", number: "INV-0001", hostedInvoiceUrl: "https://pay.stripe.test/in_1" };

  beforeEach(() => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row as never);
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_1", hostedInvoiceUrl: "https://pay.stripe.test/live" });
    send.mockResolvedValue(undefined);
  });

  it("sends the Stripe-hosted link to every invoice address", async () => {
    use(account({ invoiceEmails: ["a@x.test", "b@x.test"] }));
    const r = await billingActionsService.emailInvoice(ACTOR, "inv-1");
    expect(billingInvoiceRepository.findByOrgAndId).toHaveBeenCalledWith("o1", "inv-1");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "a@x.test", subject: "Your Travana invoice INV-0001", text: expect.stringContaining("https://pay.stripe.test/live") }));
    expect(r).toEqual({ sentTo: ["a@x.test", "b@x.test"] });
    expect(activityLogService.write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "billing.invoice.emailed" }));
  });

  it("another agency's invoice is 404 and nothing is sent", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(null);
    await expect(billingActionsService.emailInvoice(ACTOR, "inv-other")).rejects.toMatchObject({ statusCode: 404 });
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_other", hostedInvoiceUrl: "x" });
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row as never);
    await expect(billingActionsService.emailInvoice(ACTOR, "inv-1")).rejects.toMatchObject({ statusCode: 404 });
    expect(send).not.toHaveBeenCalled();
  });

  it("is 409 with no invoice addresses or no online copy, and 502 when the email service fails", async () => {
    use(account({ invoiceEmails: [] }));
    await expect(billingActionsService.emailInvoice(ACTOR, "inv-1")).rejects.toMatchObject({ code: "BILLING_NO_INVOICE_EMAILS" });
    use(account());
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_1", hostedInvoiceUrl: null });
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue({ ...row, hostedInvoiceUrl: null } as never);
    await expect(billingActionsService.emailInvoice(ACTOR, "inv-1")).rejects.toMatchObject({ code: "BILLING_INVOICE_NO_LINK" });
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_1", hostedInvoiceUrl: "https://pay.stripe.test/live" });
    send.mockRejectedValue(new Error("smtp down"));
    await expect(billingActionsService.emailInvoice(ACTOR, "inv-1")).rejects.toMatchObject({ statusCode: 502, code: "BILLING_EMAIL_FAILED" });
  });
});
