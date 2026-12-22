import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./billing.repository", () => ({
  billingRepository: { getOrCreate: vi.fn(), update: vi.fn(), applyOrganizationPlan: vi.fn(), findOrganizationPlan: vi.fn() },
}));
vi.mock("./billing-invoice.repository", () => ({ billingInvoiceRepository: { upsert: vi.fn() } }));
vi.mock("../plan/plan.repository", () => ({ planRepository: { findByStripePriceId: vi.fn(), findByCode: vi.fn() } }));
vi.mock("../organization/organization-seat.service", () => ({ organizationSeatService: { getUsage: vi.fn() } }));
vi.mock("../usage/usage.repository", () => ({ usageRepository: { upsertLimits: vi.fn() } }));

import { billingSyncService, hasLiveSubscription, mapSubscriptionStatus } from "./billing-sync.service";
import { organizationSeatService } from "../organization/organization-seat.service";
import { billingRepository } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { planRepository } from "../plan/plan.repository";
import { usageRepository } from "../usage/usage.repository";
import type { GatewayInvoice, GatewaySubscription } from "./stripe/billing-gateway";

const PLAN = { id: "p1", code: "growth", seatLimit: 20, allowances: { smsMonthly: 500, whatsappMonthly: 1000 } };

function account(over: Record<string, unknown> = {}) {
  return { orgId: "o1", billingMode: "stripe", status: "none", planCode: null, interval: null, lockedAt: null, ...over };
}

function sub(over: Partial<GatewaySubscription> = {}): GatewaySubscription {
  return {
    id: "sub_1", customerId: "cus_1", status: "active", priceId: "price_m", interval: "month",
    currentPeriodStart: new Date("2026-12-01T00:00:00Z"), currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    cancelAtPeriodEnd: false, canceledAt: null, paused: false, pauseResumesAt: null, scheduleId: null, scheduleCurrentPhaseStart: null, planCode: null, pendingChange: null,
    defaultPaymentMethodId: null, latestInvoiceId: null, trialEnd: null, ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.mocked(billingRepository.update).mockImplementation(async (_org, patch) => ({ ...account(), ...patch }) as never);
  vi.mocked(billingRepository.findOrganizationPlan).mockResolvedValue({ plan: "starter", seatLimit: 10 });
  vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ limit: 20, activeMembers: 3, pendingInvites: 0, used: 3, available: 17 });
});

describe("mapSubscriptionStatus", () => {
  it.each([
    [{ status: "active", paused: false }, "active"],
    [{ status: "trialing", paused: false }, "trialing"],
    [{ status: "past_due", paused: false }, "past_due"],
    [{ status: "unpaid", paused: false }, "unpaid"],
    [{ status: "canceled", paused: false }, "canceled"],
    [{ status: "incomplete", paused: false }, "incomplete"],
    [{ status: "incomplete_expired", paused: false }, "canceled"],
    [{ status: "paused", paused: false }, "paused"],
    [{ status: "active", paused: true }, "paused"],
    [{ status: "past_due", paused: true }, "paused"],
    [{ status: "canceled", paused: true }, "canceled"],
  ] as const)("maps %j to %s", (input, expected) => {
    expect(mapSubscriptionStatus(input)).toBe(expected);
  });
});

describe("billingSyncService.applySubscriptionState", () => {
  it("writes the account from the subscription and maps the plan through the price id", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    const out = await billingSyncService.applySubscriptionState("o1", sub());

    expect(planRepository.findByStripePriceId).toHaveBeenCalledWith("price_m");
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({
      stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", planCode: "growth", interval: "month",
      cancelAtPeriodEnd: false, pauseResumesAt: null, pendingPlanCode: null, lockedAt: null,
    });
    expect(out).toMatchObject({ matchedPlanCode: "growth", planChanged: true });
  });

  it("for a stripe-mode agency sets organisation plan + seats and copies allowances once, when the plan changes", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "starter" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    await billingSyncService.applySubscriptionState("o1", sub());

    expect(billingRepository.applyOrganizationPlan).toHaveBeenCalledWith("o1", { plan: "growth", seatLimit: 20, monthlySmsCreditLimit: 500 });
    expect(usageRepository.upsertLimits).toHaveBeenCalledWith("o1", { planTier: "growth", monthlySendsevenMsgLimit: 1000 });
  });

  it("does not re-copy allowances when the plan is unchanged (a Super Admin override stands), but keeps plan and seats", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "active" }) as never);
    vi.mocked(billingRepository.findOrganizationPlan).mockResolvedValue({ plan: "growth", seatLimit: 20 });
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    const out = await billingSyncService.applySubscriptionState("o1", sub());

    expect(out.planChanged).toBe(false);
    expect(billingRepository.applyOrganizationPlan).toHaveBeenCalledWith("o1", { plan: "growth", seatLimit: 20 });
    expect(usageRepository.upsertLimits).not.toHaveBeenCalled();
  });

  it("only copies the allowances the plan actually sets", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: { ...PLAN, allowances: {} }, interval: "year" } as never);

    await billingSyncService.applySubscriptionState("o1", sub({ interval: "year" }));

    expect(billingRepository.applyOrganizationPlan).toHaveBeenCalledWith("o1", { plan: "growth", seatLimit: 20 });
    expect(usageRepository.upsertLimits).toHaveBeenCalledWith("o1", { planTier: "growth" });
  });

  it("never touches the organisation of an agency Travana still manages by hand", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "manual" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    await billingSyncService.applySubscriptionState("o1", sub());

    expect(billingRepository.update).toHaveBeenCalled();
    expect(billingRepository.applyOrganizationPlan).not.toHaveBeenCalled();
    expect(usageRepository.upsertLimits).not.toHaveBeenCalled();
  });

  it("keeps the plan code and logs when the price is unknown (a grandfathered, archived Price)", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", interval: "month" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue(null);

    const out = await billingSyncService.applySubscriptionState("o1", sub({ priceId: "price_old", interval: "year" }));

    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ planCode: "growth", interval: "year" });
    expect(out.matchedPlanCode).toBeNull();
    expect(billingRepository.applyOrganizationPlan).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("price_old"));
  });

  it("records a scheduled change as the pending plan", async () => {
    const effectiveAt = new Date("2027-01-01T00:00:00Z");
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockImplementation(async (id) =>
      id === "price_m" ? ({ plan: PLAN, interval: "month" } as never) : ({ plan: { ...PLAN, code: "starter" }, interval: "month" } as never),
    );

    await billingSyncService.applySubscriptionState("o1", sub({ scheduleId: "sub_sched_1", pendingChange: { priceId: "price_s", effectiveAt, planCode: null, interval: "month" } }));

    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({
      stripeScheduleId: "sub_sched_1", pendingPlanCode: "starter", pendingInterval: "month", pendingEffectiveAt: effectiveAt,
    });
  });

  it("records cancel at period end and clears the pause fields when not paused", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    const canceledAt = new Date("2026-12-10T00:00:00Z");

    await billingSyncService.applySubscriptionState("o1", sub({ cancelAtPeriodEnd: true, canceledAt, pauseResumesAt: new Date("2027-02-01T00:00:00Z") }));

    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ cancelAtPeriodEnd: true, canceledAt, pauseResumesAt: null });
  });

  it("on entering a pause: status paused, resume date kept, last-paused stamped, locked", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "active" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    const resumes = new Date("2027-01-15T00:00:00Z");

    await billingSyncService.applySubscriptionState("o1", sub({ paused: true, pauseResumesAt: resumes }));

    const patch = vi.mocked(billingRepository.update).mock.calls[0]![1];
    expect(patch).toMatchObject({ status: "paused", pauseResumesAt: resumes });
    expect(patch.lastPausedAt).toBeInstanceOf(Date);
    expect(patch.lockedAt).toBeInstanceOf(Date);
  });

  it("an already-paused agency keeps its original pause stamp and lock time", async () => {
    const lockedAt = new Date("2026-12-05T00:00:00Z");
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "paused", lockedAt }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    await billingSyncService.applySubscriptionState("o1", sub({ paused: true }));

    const patch = vi.mocked(billingRepository.update).mock.calls[0]![1];
    expect(patch).not.toHaveProperty("lastPausedAt");
    expect(patch.lockedAt).toBe(lockedAt);
  });

  it("locks on unpaid and unlocks again once active", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    await billingSyncService.applySubscriptionState("o1", sub({ status: "unpaid" }));
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1].lockedAt).toBeInstanceOf(Date);

    await billingSyncService.applySubscriptionState("o1", sub({ status: "active" }));
    expect(vi.mocked(billingRepository.update).mock.calls[1]![1].lockedAt).toBeNull();
  });

  it("a canceled subscription is recorded but does not change the organisation's plan", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "active" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    await billingSyncService.applySubscriptionState("o1", sub({ status: "canceled", canceledAt: new Date() }));

    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ status: "canceled" });
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1].lockedAt).toBeInstanceOf(Date);
    expect(billingRepository.applyOrganizationPlan).not.toHaveBeenCalled();
  });

  it("canceled -> locked (owner-only) for a Stripe agency; an expired incomplete subscription counts as ended too", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "active" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    await billingSyncService.applySubscriptionState("o1", sub({ status: "incomplete_expired" }));
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ status: "canceled" });
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1].lockedAt).toBeInstanceOf(Date);
  });

  it("a first checkout that expired before ever being active does not lock the agency", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ status: "none" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    await billingSyncService.applySubscriptionState("o1", sub({ status: "incomplete_expired" }));
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1].lockedAt).toBeNull();
  });

  it("never locks an agency Travana manages by hand, whatever Stripe says", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "manual", planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    await billingSyncService.applySubscriptionState("o1", sub({ status: "unpaid" }));
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1].lockedAt).toBeNull();
  });

  it("manual -> stripe: the first sync copies the allowances even though the account already remembered the plan code", async () => {
    // The account says "growth" (e.g. set while manual), but the organisation row never had the plan applied.
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", status: "none" }) as never);
    vi.mocked(billingRepository.findOrganizationPlan).mockResolvedValue({ plan: "starter", seatLimit: 10 });
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    const out = await billingSyncService.applySubscriptionState("o1", sub());

    expect(out.planChanged).toBe(true);
    expect(billingRepository.applyOrganizationPlan).toHaveBeenCalledWith("o1", { plan: "growth", seatLimit: 20, monthlySmsCreditLimit: 500 });
    expect(usageRepository.upsertLimits).toHaveBeenCalledWith("o1", { planTier: "growth", monthlySendsevenMsgLimit: 1000 });
  });

  it("a grandfathered (archived) price still finds its plan through price.metadata.planCode and gets the plan's current values", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue(null);
    vi.mocked(planRepository.findByCode).mockResolvedValue(PLAN as never);

    const out = await billingSyncService.applySubscriptionState("o1", sub({ priceId: "price_old", planCode: "growth", interval: "year" }));

    expect(planRepository.findByCode).toHaveBeenCalledWith("growth");
    expect(out.matchedPlanCode).toBe("growth");
    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ planCode: "growth", interval: "year" });
    expect(billingRepository.applyOrganizationPlan).toHaveBeenCalledWith("o1", expect.objectContaining({ plan: "growth", seatLimit: 20 }));
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("a scheduled grandfathered price is matched by its metadata plan code and interval", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockImplementation(async (id) => (id === "price_m" ? ({ plan: PLAN, interval: "month" } as never) : null));
    vi.mocked(planRepository.findByCode).mockResolvedValue({ ...PLAN, code: "starter" } as never);
    const effectiveAt = new Date("2027-01-01T00:00:00Z");

    await billingSyncService.applySubscriptionState("o1", sub({ scheduleId: "ss_1", pendingChange: { priceId: "price_old_s", effectiveAt, planCode: "starter", interval: "year" } }));

    expect(vi.mocked(billingRepository.update).mock.calls[0]![1]).toMatchObject({ pendingPlanCode: "starter", pendingInterval: "year", pendingEffectiveAt: effectiveAt });
  });

  it("flags the schedule as spent once its current phase reached the pending change date", async () => {
    const effectiveAt = new Date("2027-01-01T00:00:00Z");
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", pendingEffectiveAt: effectiveAt }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);

    const spent = await billingSyncService.applySubscriptionState("o1", sub({ scheduleId: "ss_1", scheduleCurrentPhaseStart: effectiveAt }));
    expect(spent.scheduleSpent).toBe(true);

    const notYet = await billingSyncService.applySubscriptionState("o1", sub({ scheduleId: "ss_1", scheduleCurrentPhaseStart: new Date("2026-12-01T00:00:00Z") }));
    expect(notYet.scheduleSpent).toBe(false);
  });

  it("a schedule that was only just created (no pending date stored yet) is never called spent", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth", pendingEffectiveAt: null }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    const out = await billingSyncService.applySubscriptionState("o1", sub({ scheduleId: "ss_1", scheduleCurrentPhaseStart: new Date("2026-12-01T00:00:00Z") }));
    expect(out.scheduleSpent).toBe(false);
  });

  it("reports a seat warning when more people are in use than the applied plan allows (nobody is removed)", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: { ...PLAN, seatLimit: 3 }, interval: "month" } as never);
    vi.mocked(organizationSeatService.getUsage).mockResolvedValue({ limit: 3, activeMembers: 5, pendingInvites: 1, used: 6, available: 0 });

    const out = await billingSyncService.applySubscriptionState("o1", sub());

    expect(out.seatWarning).toEqual({ used: 6, limit: 3 });
  });

  it("no seat warning for an unlimited plan or when everyone fits", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ planCode: "growth" }) as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: { ...PLAN, seatLimit: null }, interval: "month" } as never);
    expect((await billingSyncService.applySubscriptionState("o1", sub())).seatWarning).toBeNull();
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue({ plan: PLAN, interval: "month" } as never);
    expect((await billingSyncService.applySubscriptionState("o1", sub())).seatWarning).toBeNull();
  });
});

describe("hasLiveSubscription", () => {
  it.each([
    ["active", "sub_1", true],
    ["past_due", "sub_1", true],
    ["paused", "sub_1", true],
    ["canceled", "sub_1", false],
    ["none", null, false],
    ["incomplete", "sub_1", false],
    ["active", null, false],
  ] as const)("status %s with subscription %s -> %s", (status, id, expected) => {
    expect(hasLiveSubscription({ status, stripeSubscriptionId: id })).toBe(expected);
  });
  it("clearSchedule forgets the schedule and the pending change", async () => {
    await billingSyncService.clearSchedule("o1");
    expect(billingRepository.update).toHaveBeenCalledWith("o1", { stripeScheduleId: null, pendingPlanCode: null, pendingInterval: null, pendingEffectiveAt: null });
  });

  it("404s if the account vanished between read and write", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
    vi.mocked(planRepository.findByStripePriceId).mockResolvedValue(null);
    vi.mocked(billingRepository.update).mockResolvedValue(null);
    await expect(billingSyncService.applySubscriptionState("o1", sub())).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("billingSyncService.upsertInvoice", () => {
  it("mirrors every invoice field under the agency", async () => {
    const invoice: GatewayInvoice = {
      id: "in_1", customerId: "cus_1", subscriptionId: "sub_1", number: "A-0001", status: "paid",
      periodStart: new Date("2026-12-01T00:00:00Z"), periodEnd: new Date("2027-01-01T00:00:00Z"),
      issuedAt: new Date("2026-12-01T00:00:00Z"), paidAt: new Date("2026-12-01T00:01:00Z"),
      subtotalCents: 10000, taxCents: 2000, totalCents: 12000, amountPaidCents: 12000, currency: "gbp",
      hostedInvoiceUrl: "https://x/h", invoicePdfUrl: "https://x/p", attemptCount: 1,
    };
    await billingSyncService.upsertInvoice("o1", invoice);
    expect(billingInvoiceRepository.upsert).toHaveBeenCalledWith({
      orgId: "o1", stripeInvoiceId: "in_1", number: "A-0001", status: "paid",
      periodStart: invoice.periodStart, periodEnd: invoice.periodEnd, issuedAt: invoice.issuedAt, paidAt: invoice.paidAt,
      subtotalCents: 10000, taxCents: 2000, totalCents: 12000, amountPaidCents: 12000, currency: "gbp",
      hostedInvoiceUrl: "https://x/h", invoicePdfUrl: "https://x/p", attemptCount: 1,
    });
  });
});

describe("billingSyncService.applyDefaultPaymentMethod", () => {
  it("caches the label, or clears it", async () => {
    await billingSyncService.applyDefaultPaymentMethod("o1", { type: "card", label: "Visa ending 4242" });
    expect(billingRepository.update).toHaveBeenLastCalledWith("o1", { defaultPaymentMethodType: "card", defaultPaymentMethodLabel: "Visa ending 4242" });
    await billingSyncService.applyDefaultPaymentMethod("o1", null);
    expect(billingRepository.update).toHaveBeenLastCalledWith("o1", { defaultPaymentMethodType: null, defaultPaymentMethodLabel: null });
  });
});
