import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const gateway = vi.hoisted(() => ({ creditCustomer: vi.fn(), getCustomerCreditCents: vi.fn() }));

vi.mock("../billing/stripe/billing-gateway", () => ({
  getBillingGateway: vi.fn(),
  billingNotConfigured: () => Object.assign(new Error("Online billing is not available yet."), { statusCode: 503, code: "BILLING_NOT_CONFIGURED" }),
}));
vi.mock("../billing/billing.repository", () => ({
  billingRepository: { findOrganizationProfile: vi.fn(), getOrCreate: vi.fn(), findByOrgId: vi.fn(), update: vi.fn(), withOrgLock: vi.fn() },
}));
vi.mock("../billing/billing-invoice.repository", () => ({ billingInvoiceRepository: { listRecentByOrg: vi.fn() } }));
vi.mock("../billing/billing-lock.service", () => ({ billingLockService: { invalidate: vi.fn() } }));
vi.mock("../billing/billing-reconcile.service", () => ({ billingReconcileService: { syncOrg: vi.fn() } }));
vi.mock("../billing/billing-sync.service", () => ({
  hasLiveSubscription: (a: { status: string; stripeSubscriptionId: string | null }) =>
    a.stripeSubscriptionId !== null && ["trialing", "active", "past_due", "paused", "unpaid"].includes(a.status),
}));
vi.mock("./platform-admin-audit.repository", () => ({ platformAdminAuditRepository: { create: vi.fn() } }));

import { platformAdminBillingService, stripeDashboardUrl } from "./platform-admin-billing.service";
import { getBillingGateway } from "../billing/stripe/billing-gateway";
import { billingRepository } from "../billing/billing.repository";
import { billingInvoiceRepository } from "../billing/billing-invoice.repository";
import { billingLockService } from "../billing/billing-lock.service";
import { billingReconcileService } from "../billing/billing-reconcile.service";
import { platformAdminAuditRepository } from "./platform-admin-audit.repository";

const ACTOR = { userId: "pa1", ipAddress: "1.2.3.4", userAgent: "ua", impersonating: false };
const REQ = "11111111-1111-4111-8111-111111111111";
const savedKey = process.env.STRIPE_SECRET_KEY;

function account(over: Record<string, unknown> = {}) {
  return {
    orgId: "o1", billingMode: "stripe", status: "active", planCode: "growth", interval: "month", currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    cancelAtPeriodEnd: false, canceledAt: null, pauseResumesAt: null, lockedAt: null, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1",
    lastSyncedAt: new Date("2026-12-18T01:00:00Z"), ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  process.env.STRIPE_SECRET_KEY = "sk_test_e2e_unit";
  vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue({ name: "Tina", settings: {}, createdAt: null });
  vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account() as never);
  vi.mocked(billingRepository.findByOrgId).mockResolvedValue(account() as never);
  vi.mocked(billingRepository.update).mockResolvedValue(account() as never);
  vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_o, fn) => fn());
  vi.mocked(billingInvoiceRepository.listRecentByOrg).mockResolvedValue([]);
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
});
afterEach(() => {
  if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = savedKey;
});

describe("stripeDashboardUrl", () => {
  it("builds test and live links, and none without an id or a known mode", () => {
    expect(stripeDashboardUrl("test", "customers", "cus_1")).toBe("https://dashboard.stripe.com/test/customers/cus_1");
    expect(stripeDashboardUrl("live", "subscriptions", "sub_1")).toBe("https://dashboard.stripe.com/subscriptions/sub_1");
    expect(stripeDashboardUrl(null, "customers", "cus_1")).toBeNull();
    expect(stripeDashboardUrl("live", "customers", null)).toBeNull();
  });
});

describe("platformAdminBillingService.get", () => {
  it("404s for an unknown agency", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue(null);
    await expect(platformAdminBillingService.get("o9")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("shows status, plan, ids, links, lock and last sync, with the key's mode but never the key", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(
      account({ status: "paused", pauseResumesAt: new Date("2027-01-05T00:00:00Z"), lockedAt: new Date("2026-12-10T00:00:00Z"), cancelAtPeriodEnd: true }) as never,
    );
    const view = await platformAdminBillingService.get("o1");
    expect(view).toMatchObject({
      configured: true, stripeAccountMode: "test", billingMode: "stripe", status: "paused", planCode: "growth", interval: "month",
      pausedUntil: "2027-01-05T00:00:00.000Z", locked: true, lockedAt: "2026-12-10T00:00:00.000Z", cancelAtPeriodEnd: true,
      stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", hasLiveSubscription: true,
      stripeCustomerUrl: "https://dashboard.stripe.com/test/customers/cus_1",
      stripeSubscriptionUrl: "https://dashboard.stripe.com/test/subscriptions/sub_1",
      lastSyncedAt: "2026-12-18T01:00:00.000Z",
    });
    expect(JSON.stringify(view)).not.toContain("sk_test");
  });

  it("uses live links for a live key and no links when the mode is unknown", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_abc";
    expect((await platformAdminBillingService.get("o1")).stripeCustomerUrl).toBe("https://dashboard.stripe.com/customers/cus_1");
    process.env.STRIPE_SECRET_KEY = "weird";
    expect((await platformAdminBillingService.get("o1")).stripeCustomerUrl).toBeNull();
  });

  it("shows a manual agency with no ids, not live, and the recent invoices from the mirror", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "manual", status: "none", stripeCustomerId: null, stripeSubscriptionId: null, planCode: null, interval: null }) as never);
    vi.mocked(billingInvoiceRepository.listRecentByOrg).mockResolvedValue([
      { id: "i1", number: "N-1", status: "paid", issuedAt: new Date("2026-12-01T00:00:00Z"), paidAt: new Date("2026-12-02T00:00:00Z"), totalCents: 12000, currency: "gbp", attemptCount: 1, hostedInvoiceUrl: "https://stripe.test/i1" },
    ] as never);
    const view = await platformAdminBillingService.get("o1");
    expect(view).toMatchObject({ billingMode: "manual", hasLiveSubscription: false, stripeCustomerUrl: null, stripeSubscriptionUrl: null });
    expect(view.invoices).toEqual([
      { id: "i1", number: "N-1", status: "paid", issuedAt: "2026-12-01T00:00:00.000Z", paidAt: "2026-12-02T00:00:00.000Z", totalCents: 12000, currency: "gbp", attemptCount: 1, hostedInvoiceUrl: "https://stripe.test/i1" },
    ]);
    expect(billingInvoiceRepository.listRecentByOrg).toHaveBeenCalledWith("o1", 10);
  });
});

describe("platformAdminBillingService.setMode", () => {
  it("manual to stripe charges nothing: it flips the mode, clears any lock, drops the cache and is audited", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "manual", status: "none", stripeSubscriptionId: null }) as never);
    expect(await platformAdminBillingService.setMode("o1", "stripe", ACTOR)).toEqual({ billingMode: "stripe", changed: true });
    expect(billingRepository.update).toHaveBeenCalledWith("o1", { billingMode: "stripe", lockedAt: null });
    expect(billingRepository.withOrgLock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(billingLockService.invalidate).toHaveBeenCalledWith("o1");
    expect(getBillingGateway).not.toHaveBeenCalled();
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]?.[0]).toMatchObject({
      actorUserId: "pa1", action: "org.billing.mode.change", targetOrgId: "o1", metadata: { from: "manual", to: "stripe" }, ipAddress: "1.2.3.4",
    });
  });

  it("refuses stripe when the server has no Stripe key", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    await expect(platformAdminBillingService.setMode("o1", "stripe", ACTOR)).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
    expect(billingRepository.update).not.toHaveBeenCalled();
  });

  it.each(["trialing", "active", "past_due", "paused", "unpaid"])("refuses manual while a %s subscription exists (409 with the reason)", async (status) => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ status }) as never);
    const err = await platformAdminBillingService.setMode("o1", "manual", ACTOR).catch((e: unknown) => e);
    expect(err).toMatchObject({ statusCode: 409, code: "BILLING_LIVE_SUBSCRIPTION" });
    expect((err as Error).message).toContain(status);
    expect(billingRepository.update).not.toHaveBeenCalled();
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });

  it("allows manual once the subscription has ended, and clears the lock it left", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ status: "canceled", lockedAt: new Date() }) as never);
    expect(await platformAdminBillingService.setMode("o1", "manual", ACTOR)).toEqual({ billingMode: "manual", changed: true });
    expect(billingRepository.update).toHaveBeenCalledWith("o1", { billingMode: "manual", lockedAt: null });
  });

  it("allows manual for a Stripe agency that never subscribed", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ status: "none", stripeSubscriptionId: null }) as never);
    expect((await platformAdminBillingService.setMode("o1", "manual", ACTOR)).changed).toBe(true);
  });

  it("is a quiet no-op (not audited) when the agency is already in that mode", async () => {
    expect(await platformAdminBillingService.setMode("o1", "stripe", ACTOR)).toEqual({ billingMode: "stripe", changed: false });
    expect(billingRepository.update).not.toHaveBeenCalled();
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });

  it("404s for an unknown agency", async () => {
    vi.mocked(billingRepository.findOrganizationProfile).mockResolvedValue(null);
    await expect(platformAdminBillingService.setMode("o9", "stripe", ACTOR)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("a failing audit write does not undo the change", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue(account({ billingMode: "manual", status: "none", stripeSubscriptionId: null }) as never);
    vi.mocked(platformAdminAuditRepository.create).mockRejectedValue(new Error("audit down"));
    expect((await platformAdminBillingService.setMode("o1", "stripe", ACTOR)).changed).toBe(true);
  });
});

describe("platformAdminBillingService.resync", () => {
  it("syncs through the reconcile (inside the agency lock) and audits the outcome", async () => {
    vi.mocked(billingReconcileService.syncOrg).mockResolvedValue({ status: "unpaid", planCode: "growth", locked: true, lockChanged: true });
    expect(await platformAdminBillingService.resync("o1", ACTOR)).toEqual({ status: "unpaid", planCode: "growth", locked: true, lockChanged: true });
    expect(billingReconcileService.syncOrg).toHaveBeenCalledWith("o1");
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]?.[0]).toMatchObject({
      action: "org.billing.resync", targetOrgId: "o1", metadata: { status: "unpaid", planCode: "growth", locked: true, lockChanged: true },
    });
  });

  it("refuses a manual agency and one with no subscription (409), without calling Stripe", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValueOnce(account({ billingMode: "manual" }) as never);
    await expect(platformAdminBillingService.resync("o1", ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NOT_STRIPE" });
    vi.mocked(billingRepository.getOrCreate).mockResolvedValueOnce(account({ stripeSubscriptionId: null }) as never);
    await expect(platformAdminBillingService.resync("o1", ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_SUBSCRIPTION" });
    expect(billingReconcileService.syncOrg).not.toHaveBeenCalled();
  });

  it("409s when the subscription vanished between the check and the lock", async () => {
    vi.mocked(billingReconcileService.syncOrg).mockResolvedValue(null);
    await expect(platformAdminBillingService.resync("o1", ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_SUBSCRIPTION" });
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });
});

describe("platformAdminBillingService.grantCredit", () => {
  const input = { amountPounds: 25.5, reason: "Goodwill after outage", requestId: REQ };

  beforeEach(() => {
    gateway.creditCustomer.mockResolvedValue(undefined);
    gateway.getCustomerCreditCents.mockResolvedValue(2550);
  });

  it("credits whole pence to the agency's own Stripe customer, once per requestId, and audits it", async () => {
    expect(await platformAdminBillingService.grantCredit("o1", input, ACTOR)).toEqual({ creditedCents: 2550, balanceCents: 2550 });
    expect(gateway.creditCustomer).toHaveBeenCalledWith(
      { customerId: "cus_1", amountCents: 2550, description: "Credit from Travana: Goodwill after outage" },
      { idempotencyKey: `billing:credit:o1:${REQ}` },
    );
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]?.[0]).toMatchObject({
      action: "org.billing.credit", targetOrgId: "o1", metadata: { amountCents: 2550, reason: "Goodwill after outage", balanceCents: 2550, requestId: REQ },
    });
  });

  it("rounds pounds to pence without float drift", async () => {
    await platformAdminBillingService.grantCredit("o1", { ...input, amountPounds: 19.99 }, ACTOR);
    expect(gateway.creditCustomer.mock.calls[0]?.[0]).toMatchObject({ amountCents: 1999 });
    await platformAdminBillingService.grantCredit("o1", { ...input, amountPounds: 1000 }, ACTOR);
    expect(gateway.creditCustomer.mock.calls[1]?.[0]).toMatchObject({ amountCents: 100000 });
  });

  it("refuses a manual agency and an agency with no Stripe customer (409), crediting nothing", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValueOnce(account({ billingMode: "manual" }) as never);
    await expect(platformAdminBillingService.grantCredit("o1", input, ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NOT_STRIPE" });
    vi.mocked(billingRepository.getOrCreate).mockResolvedValueOnce(account({ stripeCustomerId: null }) as never);
    await expect(platformAdminBillingService.grantCredit("o1", input, ACTOR)).rejects.toMatchObject({ statusCode: 409, code: "BILLING_NO_CUSTOMER" });
    expect(gateway.creditCustomer).not.toHaveBeenCalled();
  });

  it("503s when billing is not configured, and a Stripe failure is not audited", async () => {
    vi.mocked(getBillingGateway).mockRejectedValueOnce(Object.assign(new Error("nope"), { statusCode: 503 }));
    await expect(platformAdminBillingService.grantCredit("o1", input, ACTOR)).rejects.toMatchObject({ statusCode: 503 });
    gateway.creditCustomer.mockRejectedValueOnce(new Error("stripe down"));
    await expect(platformAdminBillingService.grantCredit("o1", input, ACTOR)).rejects.toThrow("stripe down");
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });

  it("still succeeds when the new balance cannot be read", async () => {
    gateway.getCustomerCreditCents.mockRejectedValue(new Error("stripe slow"));
    expect(await platformAdminBillingService.grantCredit("o1", input, ACTOR)).toEqual({ creditedCents: 2550, balanceCents: null });
  });
});

describe("platformAdminBillingService.assertPlanChangeAllowed", () => {
  it("refuses (409) a Stripe agency with a live subscription", async () => {
    await expect(platformAdminBillingService.assertPlanChangeAllowed("o1")).rejects.toMatchObject({ statusCode: 409, code: "BILLING_STRIPE_MANAGED" });
  });

  it("allows a manual agency (today's behaviour), a Stripe agency with no live subscription, and an agency with no account row", async () => {
    vi.mocked(billingRepository.findByOrgId).mockResolvedValueOnce(account({ billingMode: "manual" }) as never);
    await expect(platformAdminBillingService.assertPlanChangeAllowed("o1")).resolves.toBeUndefined();
    vi.mocked(billingRepository.findByOrgId).mockResolvedValueOnce(account({ status: "canceled" }) as never);
    await expect(platformAdminBillingService.assertPlanChangeAllowed("o1")).resolves.toBeUndefined();
    vi.mocked(billingRepository.findByOrgId).mockResolvedValueOnce(null);
    await expect(platformAdminBillingService.assertPlanChangeAllowed("o1")).resolves.toBeUndefined();
  });
});
