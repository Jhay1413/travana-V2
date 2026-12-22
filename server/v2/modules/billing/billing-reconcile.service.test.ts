import { describe, it, expect, vi, beforeEach } from "vitest";

const gateway = vi.hoisted(() => ({ getSubscription: vi.fn(), releaseSchedule: vi.fn() }));

vi.mock("./stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));
vi.mock("./billing.repository", () => ({
  billingRepository: { withOrgLock: vi.fn(), findByOrgId: vi.fn(), listStripeSubscribedOrgIds: vi.fn() },
}));
vi.mock("./billing-sync.service", () => ({ billingSyncService: { applySubscriptionState: vi.fn(), clearSchedule: vi.fn() } }));
vi.mock("./billing-lock.service", () => ({ billingLockService: { invalidate: vi.fn() } }));
vi.mock("./billing-webhook.service", () => ({ billingWebhookService: { retryStored: vi.fn() } }));
vi.mock("./stripe-webhook-event.repository", () => ({ stripeWebhookEventRepository: { listRetryable: vi.fn() } }));

import { billingReconcileService, RETRY_BATCH, RETRY_WINDOW_MS } from "./billing-reconcile.service";
import { getBillingGateway } from "./stripe/billing-gateway";
import { billingRepository } from "./billing.repository";
import { billingSyncService } from "./billing-sync.service";
import { billingLockService } from "./billing-lock.service";
import { billingWebhookService } from "./billing-webhook.service";
import { stripeWebhookEventRepository } from "./stripe-webhook-event.repository";
import { AppError } from "../../utils/error-handler";

const NOW = new Date("2026-12-18T02:15:00Z");
const account = (over: Record<string, unknown> = {}) => ({ orgId: "o1", billingMode: "stripe", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", lockedAt: null, ...over });
const sub = (over: Record<string, unknown> = {}) => ({ id: "sub_1", customerId: "cus_1", status: "unpaid", scheduleId: null, ...over });
const applied = (over: Record<string, unknown> = {}) => ({
  account: { status: "unpaid", planCode: "growth", lockedAt: new Date() }, scheduleSpent: false, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
  vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_o, fn) => fn());
  vi.mocked(billingRepository.listStripeSubscribedOrgIds).mockResolvedValue([]);
  vi.mocked(stripeWebhookEventRepository.listRetryable).mockResolvedValue([]);
  vi.mocked(billingRepository.findByOrgId).mockResolvedValue(account() as never);
  gateway.getSubscription.mockResolvedValue(sub());
  vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue(applied() as never);
});

describe("billingReconcileService.syncOrg", () => {
  it("re-fetches the subscription inside the agency's lock and applies it, reporting that the lock came on", async () => {
    const out = await billingReconcileService.syncOrg("o1");
    expect(billingRepository.withOrgLock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(gateway.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalledWith("o1", expect.objectContaining({ id: "sub_1" }));
    expect(out).toEqual({ status: "unpaid", planCode: "growth", locked: true, lockChanged: true });
    expect(billingLockService.invalidate).toHaveBeenCalledWith("o1");
  });

  it("reports no change when the lock state is the same before and after", async () => {
    vi.mocked(billingRepository.findByOrgId).mockResolvedValue(account({ lockedAt: new Date() }) as never);
    expect((await billingReconcileService.syncOrg("o1"))?.lockChanged).toBe(false);
  });

  it("reports the lock coming off after a payment", async () => {
    vi.mocked(billingRepository.findByOrgId).mockResolvedValue(account({ lockedAt: new Date() }) as never);
    vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue(applied({ account: { status: "active", planCode: "growth", lockedAt: null } }) as never);
    expect(await billingReconcileService.syncOrg("o1")).toEqual({ status: "active", planCode: "growth", locked: false, lockChanged: true });
  });

  it("does nothing for a manual agency or one without a subscription", async () => {
    vi.mocked(billingRepository.findByOrgId).mockResolvedValueOnce(account({ billingMode: "manual" }) as never);
    expect(await billingReconcileService.syncOrg("o1")).toBeNull();
    vi.mocked(billingRepository.findByOrgId).mockResolvedValueOnce(account({ stripeSubscriptionId: null }) as never);
    expect(await billingReconcileService.syncOrg("o1")).toBeNull();
    expect(gateway.getSubscription).not.toHaveBeenCalled();
  });

  it("refuses a subscription that belongs to another customer", async () => {
    gateway.getSubscription.mockResolvedValue(sub({ customerId: "cus_other" }));
    await expect(billingReconcileService.syncOrg("o1")).rejects.toMatchObject({ statusCode: 409 });
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it("releases a spent schedule like the webhook does", async () => {
    gateway.getSubscription.mockResolvedValue(sub({ scheduleId: "sched_1" }));
    vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue(applied({ scheduleSpent: true }) as never);
    await billingReconcileService.syncOrg("o1");
    expect(gateway.releaseSchedule).toHaveBeenCalledWith("sched_1");
    expect(billingSyncService.clearSchedule).toHaveBeenCalledWith("o1");
  });

  it("503s through the gateway when billing is not configured", async () => {
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("nope", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(billingReconcileService.syncOrg("o1")).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe("billingReconcileService.run", () => {
  it("does nothing, and says so, when billing is not configured", async () => {
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("nope", 503, true, "BILLING_NOT_CONFIGURED"));
    const summary = await billingReconcileService.run(NOW);
    expect(summary).toMatchObject({ configured: false, orgsChecked: 0 });
    expect(billingRepository.listStripeSubscribedOrgIds).not.toHaveBeenCalled();
  });

  it("syncs every subscribed agency and counts the locks it changed", async () => {
    vi.mocked(billingRepository.listStripeSubscribedOrgIds).mockResolvedValue(["o1", "o2"]);
    vi.mocked(billingRepository.findByOrgId).mockImplementation(async (id) => account({ orgId: id }) as never);
    const summary = await billingReconcileService.run(NOW);
    expect(summary).toMatchObject({ configured: true, orgsChecked: 2, orgsFailed: 0, lockChanged: 2 });
  });

  it("one broken agency does not stop the others (never throws)", async () => {
    vi.mocked(billingRepository.listStripeSubscribedOrgIds).mockResolvedValue(["o1", "o2"]);
    gateway.getSubscription.mockRejectedValueOnce(new Error("stripe down")).mockResolvedValueOnce(sub());
    const summary = await billingReconcileService.run(NOW);
    expect(summary).toMatchObject({ orgsChecked: 2, orgsFailed: 1 });
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalledTimes(1);
  });

  it("survives a failure listing agencies and still retries stuck events", async () => {
    vi.mocked(billingRepository.listStripeSubscribedOrgIds).mockRejectedValue(new Error("db down"));
    vi.mocked(stripeWebhookEventRepository.listRetryable).mockResolvedValue([{ id: "evt_1", type: "invoice.paid", payload: {} }]);
    vi.mocked(billingWebhookService.retryStored).mockResolvedValue("processed");
    const summary = await billingReconcileService.run(NOW);
    expect(summary).toMatchObject({ orgsChecked: 0, eventsRetried: 1 });
  });

  it("retries failed and stuck events through the webhook claim path, within the window", async () => {
    const stuck = [
      { id: "evt_1", type: "invoice.paid", payload: { id: "evt_1" } },
      { id: "evt_2", type: "customer.subscription.updated", payload: { id: "evt_2" } },
      { id: "evt_3", type: "invoice.paid", payload: { id: "evt_3" } },
      { id: "evt_4", type: "invoice.paid", payload: { id: "evt_4" } },
    ];
    vi.mocked(stripeWebhookEventRepository.listRetryable).mockResolvedValue(stuck);
    vi.mocked(billingWebhookService.retryStored)
      .mockResolvedValueOnce("processed")
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("duplicate")
      .mockRejectedValueOnce(new Error("boom"));
    const summary = await billingReconcileService.run(NOW);
    expect(stripeWebhookEventRepository.listRetryable).toHaveBeenCalledWith(NOW, RETRY_WINDOW_MS, RETRY_BATCH);
    expect(billingWebhookService.retryStored).toHaveBeenCalledTimes(4);
    expect(billingWebhookService.retryStored).toHaveBeenNthCalledWith(1, stuck[0]);
    // processed counts as retried, a duplicate (someone else has it) as neither, failures and throws as failed
    expect(summary).toMatchObject({ eventsRetried: 1, eventsFailed: 2 });
  });

  it("survives a failure listing stuck events", async () => {
    vi.mocked(stripeWebhookEventRepository.listRetryable).mockRejectedValue(new Error("db down"));
    await expect(billingReconcileService.run(NOW)).resolves.toMatchObject({ configured: true, eventsRetried: 0 });
  });
});
