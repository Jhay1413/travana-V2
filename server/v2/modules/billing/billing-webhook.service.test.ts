import { describe, it, expect, vi, beforeEach } from "vitest";

const gateway = vi.hoisted(() => ({
  constructEvent: vi.fn(),
  reduceStoredEvent: vi.fn(),
  getSubscription: vi.fn(),
  getInvoice: vi.fn(),
  getCheckoutSession: vi.fn(),
  getCustomer: vi.fn(),
  getPaymentMethod: vi.fn(),
  listPaymentMethods: vi.fn(),
  releaseSchedule: vi.fn(),
}));

vi.mock("./stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));
vi.mock("./billing.repository", () => ({ billingRepository: { findByStripeCustomerId: vi.fn(), findByOrgId: vi.fn(), withOrgLock: vi.fn() } }));
vi.mock("./stripe-webhook-event.repository", () => ({
  stripeWebhookEventRepository: { claim: vi.fn(), markProcessed: vi.fn(), markIgnored: vi.fn(), markFailed: vi.fn() },
}));
vi.mock("./billing-sync.service", () => ({
  billingSyncService: { applySubscriptionState: vi.fn(), upsertInvoice: vi.fn(), applyDefaultPaymentMethod: vi.fn(), clearSchedule: vi.fn() },
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { write: vi.fn() } }));
vi.mock("./billing-lock.service", () => ({ billingLockService: { invalidate: vi.fn() } }));

import { billingWebhookService, HANDLED_EVENT_TYPES } from "./billing-webhook.service";
import { getBillingGateway } from "./stripe/billing-gateway";
import { billingRepository } from "./billing.repository";
import { stripeWebhookEventRepository as events } from "./stripe-webhook-event.repository";
import { billingSyncService } from "./billing-sync.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { billingLockService } from "./billing-lock.service";
import { AppError } from "../../utils/error-handler";

const BODY = Buffer.from("{}");
const ACCOUNT = { orgId: "o1", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", planCode: "growth" };

function event(over: Record<string, unknown> = {}) {
  return {
    id: "evt_1", type: "customer.subscription.updated", createdAt: new Date(), objectId: "sub_1", customerId: "cus_1",
    subscriptionId: "sub_1", invoiceId: null, paymentMethodId: null, metadataOrgId: null, payload: { id: "evt_1" }, ...over,
  };
}
const SUB = { id: "sub_1", customerId: "cus_1", status: "active" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
  vi.mocked(events.claim).mockResolvedValue(true);
  vi.mocked(billingRepository.findByStripeCustomerId).mockResolvedValue(ACCOUNT as never);
  gateway.constructEvent.mockReturnValue(event());
  gateway.getSubscription.mockResolvedValue(SUB);
  vi.mocked(billingRepository.findByOrgId).mockResolvedValue(ACCOUNT as never);
  vi.mocked(billingRepository.withOrgLock).mockImplementation(async (_org, fn) => fn());
  vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue({
    account: { status: "active", planCode: "growth" }, matchedPlanCode: "growth", planChanged: false, scheduleSpent: false, seatWarning: null,
  } as never);
});

describe("billingWebhookService.receive: what Stripe is told", () => {
  it("503s when billing is not configured, before reading anything", async () => {
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("nope", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(billingWebhookService.receive(BODY, "sig")).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
    expect(events.claim).not.toHaveBeenCalled();
  });

  it("400s without a signature header or without a body", async () => {
    await expect(billingWebhookService.receive(BODY, undefined)).rejects.toMatchObject({ statusCode: 400 });
    await expect(billingWebhookService.receive(undefined, "sig")).rejects.toMatchObject({ statusCode: 400 });
    expect(gateway.constructEvent).not.toHaveBeenCalled();
  });

  it("400s on a bad signature and stores nothing", async () => {
    gateway.constructEvent.mockImplementation(() => {
      throw new AppError("Invalid webhook signature", 400, true, "INVALID_SIGNATURE");
    });
    await expect(billingWebhookService.receive(BODY, "bad")).rejects.toMatchObject({ statusCode: 400 });
    expect(events.claim).not.toHaveBeenCalled();
  });

  it("passes the raw body and the signature to the gateway", async () => {
    await billingWebhookService.receive(BODY, "t=1,v1=abc");
    expect(gateway.constructEvent).toHaveBeenCalledWith(BODY, "t=1,v1=abc");
  });
});

describe("billingWebhookService.retryStored (the nightly reconcile's retry)", () => {
  const STORED = { id: "evt_1", type: "customer.subscription.updated", payload: { id: "evt_1", type: "customer.subscription.updated" } };

  beforeEach(() => {
    gateway.reduceStoredEvent.mockReturnValue(event());
  });

  it("rebuilds the event from the stored payload (no signature) and handles it through the same claim and lock", async () => {
    expect(await billingWebhookService.retryStored(STORED)).toBe("processed");
    expect(gateway.reduceStoredEvent).toHaveBeenCalledWith(STORED.payload);
    expect(gateway.constructEvent).not.toHaveBeenCalled();
    expect(events.claim).toHaveBeenCalledWith({ id: "evt_1", type: "customer.subscription.updated", payload: STORED.payload });
    expect(billingRepository.withOrgLock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(events.markProcessed).toHaveBeenCalledWith("evt_1", "o1");
    expect(billingLockService.invalidate).toHaveBeenCalledWith("o1");
  });

  it("does nothing when someone else holds the claim (a live delivery or a younger retry)", async () => {
    vi.mocked(events.claim).mockResolvedValue(false);
    expect(await billingWebhookService.retryStored(STORED)).toBe("duplicate");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it("a handler failure is recorded and returned, not thrown", async () => {
    gateway.getSubscription.mockRejectedValue(new Error("stripe down"));
    expect(await billingWebhookService.retryStored(STORED)).toBe("failed");
    expect(events.markFailed).toHaveBeenCalledWith("evt_1", "stripe down", "o1");
  });

  it("503s when billing is not configured, before reading anything", async () => {
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("nope", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(billingWebhookService.retryStored(STORED)).rejects.toMatchObject({ statusCode: 503 });
    expect(events.claim).not.toHaveBeenCalled();
  });
});

describe("billingWebhookService.receive: idempotency and routing", () => {
  it("a redelivered event is a no-op", async () => {
    vi.mocked(events.claim).mockResolvedValue(false);
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("duplicate");
    expect(billingRepository.findByStripeCustomerId).not.toHaveBeenCalled();
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it("records the event (id, type, payload) before doing any work", async () => {
    await billingWebhookService.receive(BODY, "sig");
    expect(events.claim).toHaveBeenCalledWith({ id: "evt_1", type: "customer.subscription.updated", payload: { id: "evt_1" } });
  });

  it("an unknown customer is ignored, not failed", async () => {
    vi.mocked(billingRepository.findByStripeCustomerId).mockResolvedValue(null);
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(events.markIgnored).toHaveBeenCalledWith("evt_1", "unknown customer");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it("an event with no customer at all is ignored", async () => {
    gateway.constructEvent.mockReturnValue(event({ customerId: null }));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(billingRepository.findByStripeCustomerId).not.toHaveBeenCalled();
  });

  it("ignores an event whose metadata org disagrees with the customer's agency", async () => {
    gateway.constructEvent.mockReturnValue(event({ metadataOrgId: "someone-else" }));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(events.markIgnored).toHaveBeenCalledWith("evt_1", expect.stringContaining("metadata"), "o1");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it("ignores an event type it does not handle, still answering fine", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "charge.succeeded" }));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(events.markIgnored).toHaveBeenCalledWith("evt_1", "event type is not handled", "o1");
  });

  it("a handler error is stored on the event and reported as failed (the controller still answers 200)", async () => {
    gateway.getSubscription.mockRejectedValue(new Error("stripe down"));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("failed");
    expect(events.markFailed).toHaveBeenCalledWith("evt_1", "stripe down", "o1");
    expect(events.markProcessed).not.toHaveBeenCalled();
  });
});

describe("billingWebhookService.receive: each event type", () => {
  it.each([
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.paused",
    "customer.subscription.resumed",
  ])("%s re-fetches the subscription and applies it, then logs it", async (type) => {
    gateway.constructEvent.mockReturnValue(event({ type }));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(gateway.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(billingSyncService.applySubscriptionState).toHaveBeenCalledWith("o1", SUB);
    expect(events.markProcessed).toHaveBeenCalledWith("evt_1", "o1");
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action: "billing.subscription.changed", entityType: "billing" }));
  });

  it("customer.subscription.deleted is logged as the subscription ending", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "customer.subscription.deleted" }));
    gateway.getSubscription.mockResolvedValue({ ...SUB, status: "canceled" });
    await billingWebhookService.receive(BODY, "sig");
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action: "billing.subscription.canceled" }));
  });

  it("a late event about an ended, replaced subscription does not overwrite the current one", async () => {
    gateway.constructEvent.mockReturnValue(event({ subscriptionId: "sub_old", type: "customer.subscription.deleted" }));
    gateway.getSubscription.mockResolvedValue({ ...SUB, id: "sub_old", status: "canceled" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it("a subscription that belongs to another customer is a failure, never applied", async () => {
    gateway.getSubscription.mockResolvedValue({ ...SUB, customerId: "cus_other" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("failed");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  const INVOICE = { id: "in_1", customerId: "cus_1", subscriptionId: "sub_1", number: "A-1", status: "paid", totalCents: 12000, attemptCount: 1 };
  it.each([
    ["invoice.finalized", "billing.invoice.updated"],
    ["invoice.paid", "billing.invoice.paid"],
    ["invoice.payment_failed", "billing.payment.failed"],
    ["invoice.payment_action_required", "billing.payment.action_required"],
    ["invoice.voided", "billing.invoice.updated"],
    ["invoice.marked_uncollectible", "billing.invoice.updated"],
  ])("%s mirrors the invoice, refreshes the subscription and logs %s", async (type, action) => {
    gateway.constructEvent.mockReturnValue(event({ type, invoiceId: "in_1", objectId: "in_1", subscriptionId: null }));
    gateway.getInvoice.mockResolvedValue(INVOICE);
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(gateway.getInvoice).toHaveBeenCalledWith("in_1");
    expect(billingSyncService.upsertInvoice).toHaveBeenCalledWith("o1", INVOICE);
    expect(gateway.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action }));
  });

  it("an invoice that is not the customer's is ignored and never stored", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "invoice.paid", invoiceId: "in_1", subscriptionId: null }));
    gateway.getInvoice.mockResolvedValue({ ...INVOICE, customerId: "cus_other" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(billingSyncService.upsertInvoice).not.toHaveBeenCalled();
  });

  it("checkout.session.completed (subscription) applies the new subscription", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "checkout.session.completed", objectId: "cs_1", subscriptionId: null }));
    gateway.getCheckoutSession.mockResolvedValue({ id: "cs_1", mode: "subscription", subscriptionId: "sub_1", orgId: "o1" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(gateway.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action: "billing.checkout.completed" }));
  });

  it("checkout.session.completed (setup) caches the new payment method", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "checkout.session.completed", objectId: "cs_2", subscriptionId: null }));
    gateway.getCheckoutSession.mockResolvedValue({ id: "cs_2", mode: "setup", subscriptionId: null, orgId: "o1" });
    gateway.getCustomer.mockResolvedValue({ id: "cus_1", defaultPaymentMethodId: "pm_1" });
    gateway.getPaymentMethod.mockResolvedValue({ id: "pm_1", type: "card", label: "Visa ending 4242" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(billingSyncService.applyDefaultPaymentMethod).toHaveBeenCalledWith("o1", { type: "card", label: "Visa ending 4242" });
  });

  it("a checkout session for another agency is ignored", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "checkout.session.completed", objectId: "cs_3", subscriptionId: null }));
    gateway.getCheckoutSession.mockResolvedValue({ id: "cs_3", mode: "subscription", subscriptionId: "sub_1", orgId: "o2" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("ignored");
    expect(billingSyncService.applySubscriptionState).not.toHaveBeenCalled();
  });

  it.each(["customer.updated", "payment_method.attached", "payment_method.detached"])("%s refreshes the cached default payment method", async (type) => {
    gateway.constructEvent.mockReturnValue(event({ type, subscriptionId: null }));
    gateway.getCustomer.mockResolvedValue({ id: "cus_1", defaultPaymentMethodId: null });
    gateway.listPaymentMethods.mockResolvedValue([{ id: "pm_2", type: "bacs_debit", label: "Bacs Direct Debit ending 1234" }]);
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(billingSyncService.applyDefaultPaymentMethod).toHaveBeenCalledWith("o1", { type: "bacs_debit", label: "Bacs Direct Debit ending 1234" });
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action: type === "customer.updated" ? "billing.details.updated" : "billing.payment_method.changed" }));
  });

  it("clears the cached label when the customer has no payment method left", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "payment_method.detached", subscriptionId: null }));
    gateway.getCustomer.mockResolvedValue({ id: "cus_1", defaultPaymentMethodId: null });
    gateway.listPaymentMethods.mockResolvedValue([]);
    await billingWebhookService.receive(BODY, "sig");
    expect(billingSyncService.applyDefaultPaymentMethod).toHaveBeenCalledWith("o1", null);
  });

  it("mandate.updated finds the customer through its payment method", async () => {
    gateway.constructEvent.mockReturnValue(event({ type: "mandate.updated", customerId: null, paymentMethodId: "pm_9", subscriptionId: null, objectId: "mandate_1" }));
    gateway.getPaymentMethod.mockImplementation(async (id: string) => (id === "pm_9" ? { id, type: "bacs_debit", label: "Bacs Direct Debit ending 1234", customerId: "cus_1" } : { id, type: "bacs_debit", label: "Bacs Direct Debit ending 1234" }));
    gateway.getCustomer.mockResolvedValue({ id: "cus_1", defaultPaymentMethodId: "pm_9" });
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(billingRepository.findByStripeCustomerId).toHaveBeenCalledWith("cus_1");
  });

  it("handles the event inside the agency's lock and re-reads the subscription there", async () => {
    const order: string[] = [];
    vi.mocked(billingRepository.withOrgLock).mockImplementation(async (orgId, fn) => {
      order.push(`lock:${orgId}`);
      const out = await fn();
      order.push("unlock");
      return out;
    });
    gateway.getSubscription.mockImplementation(async () => {
      order.push("stripe-fetch");
      return SUB;
    });
    vi.mocked(billingSyncService.applySubscriptionState).mockImplementation(async () => {
      order.push("apply");
      return { account: { status: "active", planCode: "growth" }, matchedPlanCode: "growth", planChanged: false, scheduleSpent: false, seatWarning: null } as never;
    });
    await billingWebhookService.receive(BODY, "sig");
    expect(order).toEqual(["lock:o1", "stripe-fetch", "apply", "unlock"]);
    expect(billingRepository.findByOrgId).toHaveBeenCalledWith("o1");
  });

  it("a release of a spent schedule happens at Stripe, then the account forgets it", async () => {
    vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue({
      account: { status: "active", planCode: "starter" }, matchedPlanCode: "starter", planChanged: true, scheduleSpent: true, seatWarning: null,
    } as never);
    gateway.getSubscription.mockResolvedValue({ ...SUB, scheduleId: "ss_1" });
    await billingWebhookService.receive(BODY, "sig");
    expect(gateway.releaseSchedule).toHaveBeenCalledWith("ss_1");
    expect(billingSyncService.clearSchedule).toHaveBeenCalledWith("o1");
  });

  it("does not release a schedule that is not spent", async () => {
    gateway.getSubscription.mockResolvedValue({ ...SUB, scheduleId: "ss_1" });
    await billingWebhookService.receive(BODY, "sig");
    expect(gateway.releaseSchedule).not.toHaveBeenCalled();
  });

  it("logs a seat warning after the work when the plan has fewer seats than people", async () => {
    vi.mocked(billingSyncService.applySubscriptionState).mockResolvedValue({
      account: { status: "active", planCode: "starter" }, matchedPlanCode: "starter", planChanged: true, scheduleSpent: false, seatWarning: { used: 6, limit: 3 },
    } as never);
    await billingWebhookService.receive(BODY, "sig");
    expect(activityLogService.write).toHaveBeenCalledWith({ orgId: "o1" }, expect.objectContaining({ action: "billing.seats.over_limit", metadata: expect.objectContaining({ used: 6, limit: 3 }) }));
  });

  it("a failing activity-log write does not turn a processed event into a failed one", async () => {
    vi.mocked(activityLogService.write).mockRejectedValue(new Error("log table down"));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(events.markProcessed).toHaveBeenCalledWith("evt_1", "o1");
    expect(events.markFailed).not.toHaveBeenCalled();
  });

  it("a failure inside the lock is recorded after the rollback and reported as failed", async () => {
    gateway.getSubscription.mockRejectedValue(new Error("stripe down"));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("failed");
    expect(events.markFailed).toHaveBeenCalledWith("evt_1", "stripe down", "o1");
    expect(activityLogService.write).not.toHaveBeenCalled();
  });

  it("a redelivery of a failed or stuck event is handled again (the claim says yes), and processed", async () => {
    vi.mocked(events.claim).mockResolvedValueOnce(true); // what the repository returns for a failed / stale row
    gateway.getSubscription.mockRejectedValueOnce(new Error("stripe down")).mockResolvedValue(SUB);
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("failed");
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("processed");
    expect(events.claim).toHaveBeenCalledTimes(2);
  });

  it("forgets the agency's cached access-lock answer once its event has committed", async () => {
    await billingWebhookService.receive(BODY, "sig");
    expect(billingLockService.invalidate).toHaveBeenCalledWith("o1");
  });

  it("does not touch the cache when the handler failed (nothing was committed)", async () => {
    gateway.getSubscription.mockRejectedValue(new Error("stripe down"));
    await billingWebhookService.receive(BODY, "sig");
    expect(billingLockService.invalidate).not.toHaveBeenCalled();
  });

  it("a lock timeout (BILLING_BUSY) ends as a failed event, which the controller answers 5xx so Stripe retries, and stays reclaimable", async () => {
    vi.mocked(billingRepository.withOrgLock).mockRejectedValue(new AppError("Another billing change is in progress, try again.", 409, true, "BILLING_BUSY"));
    expect(await billingWebhookService.receive(BODY, "sig")).toBe("failed");
    expect(events.markFailed).toHaveBeenCalledWith("evt_1", expect.stringContaining("Another billing change"), "o1");
    expect(events.markProcessed).not.toHaveBeenCalled();
    expect(billingLockService.invalidate).not.toHaveBeenCalled();
  });

  it("lists every handled type", () => {
    expect(HANDLED_EVENT_TYPES).toEqual(
      expect.arrayContaining([
        "checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
        "customer.subscription.paused", "customer.subscription.resumed", "invoice.finalized", "invoice.paid", "invoice.payment_failed",
        "invoice.payment_action_required", "invoice.voided", "invoice.marked_uncollectible", "customer.updated", "payment_method.attached",
        "payment_method.detached", "mandate.updated",
      ]),
    );
  });
});
