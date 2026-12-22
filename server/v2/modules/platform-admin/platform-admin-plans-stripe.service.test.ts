import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../plan/plan.repository", () => ({ planRepository: { findByCode: vi.fn(), update: vi.fn() } }));
vi.mock("./platform-admin-audit.repository", () => ({ platformAdminAuditRepository: { create: vi.fn() } }));
vi.mock("../billing/stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));
vi.mock("../../config/stripe", () => ({ isBillingConfigured: vi.fn() }));

import { platformAdminPlansService } from "./platform-admin-plans.service";
import { planRepository } from "../plan/plan.repository";
import { platformAdminAuditRepository } from "./platform-admin-audit.repository";
import { getBillingGateway } from "../billing/stripe/billing-gateway";
import { isBillingConfigured } from "../../config/stripe";
import { AppError } from "../../utils/error-handler";

const ACTOR = { userId: "pa1", ipAddress: "1.2.3.4", userAgent: "ua", impersonating: false };

const gateway = {
  upsertProduct: vi.fn(),
  getPrice: vi.fn(),
  createPrice: vi.fn(),
  archivePrice: vi.fn(),
};

function row(over: Record<string, unknown> = {}) {
  return {
    id: "p1", code: "pro", name: "Pro", tagline: "For teams", priceCents: 9900, priceCentsYearly: 99000, currency: "gbp",
    seatLimit: 10, branchLimit: 2, allowances: {}, features: {}, isPublic: true, isActive: true, sortOrder: 0,
    stripeProductId: null, stripePriceMonthlyId: null, stripePriceYearlyId: null,
    createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: null, ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
  gateway.upsertProduct.mockResolvedValue({ id: "prod_1" });
  gateway.createPrice.mockImplementation(async (i: { interval: string; amountCents: number }) => ({ id: `price_${i.interval}_new`, amountCents: i.amountCents, interval: i.interval, active: true }));
  vi.mocked(planRepository.update).mockImplementation(async (_c, patch) => row(patch) as never);
});

describe("platformAdminPlansService.stripeStatus", () => {
  it("reports whether Stripe is set up", () => {
    vi.mocked(isBillingConfigured).mockReturnValue(true);
    expect(platformAdminPlansService.stripeStatus()).toEqual({ configured: true });
    vi.mocked(isBillingConfigured).mockReturnValue(false);
    expect(platformAdminPlansService.stripeStatus()).toEqual({ configured: false });
  });
});

describe("platformAdminPlansService.syncStripe", () => {
  it("404s for an unknown plan before touching Stripe", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    await expect(platformAdminPlansService.syncStripe("nope", ACTOR)).rejects.toMatchObject({ statusCode: 404 });
    expect(getBillingGateway).not.toHaveBeenCalled();
  });

  it("503s when Stripe is not configured and changes nothing", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("not configured", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(platformAdminPlansService.syncStripe("pro", ACTOR)).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
    expect(planRepository.update).not.toHaveBeenCalled();
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });

  it("first sync: creates the product and both prices, stores the ids and audits", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);

    const out = await platformAdminPlansService.syncStripe("pro", ACTOR);

    expect(gateway.upsertProduct).toHaveBeenCalledWith({ productId: null, planCode: "pro", name: "Pro", description: "For teams" });
    expect(gateway.createPrice).toHaveBeenCalledWith(expect.objectContaining({ productId: "prod_1", amountCents: 9900, interval: "month", currency: "gbp", planCode: "pro" }), expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect(gateway.createPrice).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 99000, interval: "year" }), expect.anything());
    expect(planRepository.update).toHaveBeenCalledWith("pro", { stripeProductId: "prod_1", stripePriceMonthlyId: "price_month_new", stripePriceYearlyId: "price_year_new" });
    expect(gateway.archivePrice).not.toHaveBeenCalled();
    expect(out).toMatchObject({ stripeProductId: "prod_1", stripePriceMonthlyId: "price_month_new" });
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0]).toMatchObject({
      actorUserId: "pa1", action: "plan.stripe_sync", metadata: { code: "pro", productId: "prod_1", monthly: { action: "created" }, yearly: { action: "created" } },
    });
  });

  it("unchanged amounts: reuses the live prices and creates nothing", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ stripeProductId: "prod_1", stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y" }) as never);
    gateway.getPrice.mockImplementation(async (id: string) => (id === "price_m" ? { id, amountCents: 9900, interval: "month", active: true } : { id, amountCents: 99000, interval: "year", active: true }));

    await platformAdminPlansService.syncStripe("pro", ACTOR);

    expect(gateway.createPrice).not.toHaveBeenCalled();
    expect(gateway.archivePrice).not.toHaveBeenCalled();
    expect(planRepository.update).toHaveBeenCalledWith("pro", { stripeProductId: "prod_1", stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y" });
    expect(gateway.upsertProduct).toHaveBeenCalledWith(expect.objectContaining({ productId: "prod_1" }));
  });

  it("a changed amount gets a NEW price and the old one is archived after the ids are saved (grandfathering)", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ priceCents: 12900, stripeProductId: "prod_1", stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y" }) as never);
    gateway.getPrice.mockImplementation(async (id: string) => (id === "price_m" ? { id, amountCents: 9900, interval: "month", active: true } : { id, amountCents: 99000, interval: "year", active: true }));
    const order: string[] = [];
    vi.mocked(planRepository.update).mockImplementation(async (_c, patch) => {
      order.push("save");
      return row(patch) as never;
    });
    gateway.archivePrice.mockImplementation(async () => {
      order.push("archive");
    });

    await platformAdminPlansService.syncStripe("pro", ACTOR);

    expect(gateway.createPrice).toHaveBeenCalledTimes(1);
    expect(gateway.createPrice).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 12900, interval: "month" }), expect.anything());
    expect(planRepository.update).toHaveBeenCalledWith("pro", expect.objectContaining({ stripePriceMonthlyId: "price_month_new", stripePriceYearlyId: "price_y" }));
    expect(gateway.archivePrice).toHaveBeenCalledTimes(1);
    expect(gateway.archivePrice).toHaveBeenCalledWith("price_m");
    expect(order).toEqual(["save", "archive"]);
  });

  it("a price that Stripe no longer has (or archived there) is replaced, and an archived one is not archived twice", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ stripeProductId: "prod_1", stripePriceMonthlyId: "price_gone", stripePriceYearlyId: "price_arch" }) as never);
    gateway.getPrice.mockImplementation(async (id: string) => (id === "price_gone" ? null : { id, amountCents: 99000, interval: "year", active: false }));

    await platformAdminPlansService.syncStripe("pro", ACTOR);

    expect(gateway.createPrice).toHaveBeenCalledTimes(2);
    expect(gateway.archivePrice).not.toHaveBeenCalled();
  });

  it("removing the yearly option archives its price and clears the id", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ priceCentsYearly: null, stripeProductId: "prod_1", stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y" }) as never);
    gateway.getPrice.mockResolvedValue({ id: "price_m", amountCents: 9900, interval: "month", active: true });

    await platformAdminPlansService.syncStripe("pro", ACTOR);

    expect(planRepository.update).toHaveBeenCalledWith("pro", { stripeProductId: "prod_1", stripePriceMonthlyId: "price_m", stripePriceYearlyId: null });
    expect(gateway.archivePrice).toHaveBeenCalledWith("price_y");
  });

  it("the same change in a retry uses the same idempotency key (so Stripe returns the same price)", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);
    await platformAdminPlansService.syncStripe("pro", ACTOR);
    await platformAdminPlansService.syncStripe("pro", ACTOR);
    const keys = gateway.createPrice.mock.calls.map((c) => (c[1] as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toBe(keys[2]);
    expect(keys[0]).not.toBe(keys[1]);
  });
});
