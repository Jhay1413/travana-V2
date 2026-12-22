import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { billingNotConfigured, getBillingGateway, setBillingGatewayForTests, type BillingGateway } from "./billing-gateway";
import { reduceEvent } from "./stripe-gateway";

describe("getBillingGateway", () => {
  const saved = process.env.STRIPE_SECRET_KEY;
  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    setBillingGatewayForTests(null);
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = saved;
    setBillingGatewayForTests(null);
  });

  it("throws 503 BILLING_NOT_CONFIGURED when there is no Stripe key", async () => {
    await expect(getBillingGateway()).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
  });

  it("returns the test double when one is installed, even without a key", async () => {
    const double = {} as BillingGateway;
    setBillingGatewayForTests(double);
    await expect(getBillingGateway()).resolves.toBe(double);
  });

  it("builds the real SDK gateway (no network call) when a key is set", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_e2e_unit";
    const gateway = await getBillingGateway();
    expect(typeof gateway.constructEvent).toBe("function");
    expect(await getBillingGateway()).toBe(gateway);
  });

  it("billingNotConfigured is the one 503 every service throws", () => {
    expect(billingNotConfigured()).toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
  });
});

describe("reduceEvent", () => {
  const base = { id: "evt_1", created: 1_800_000_000 };

  it("takes the subscription, customer and org cross-check from a subscription event", () => {
    const e = reduceEvent({ ...base, type: "customer.subscription.updated", data: { object: { id: "sub_1", object: "subscription", customer: "cus_1", metadata: { orgId: "o1" } } } });
    expect(e).toMatchObject({ id: "evt_1", objectId: "sub_1", customerId: "cus_1", subscriptionId: "sub_1", invoiceId: null, metadataOrgId: "o1" });
    expect(e.createdAt.toISOString()).toBe(new Date(1_800_000_000_000).toISOString());
  });

  it("finds the subscription of an invoice under parent.subscription_details", () => {
    const e = reduceEvent({
      ...base,
      type: "invoice.paid",
      data: { object: { id: "in_1", object: "invoice", customer: "cus_1", parent: { subscription_details: { subscription: "sub_9" } } } },
    });
    expect(e).toMatchObject({ invoiceId: "in_1", subscriptionId: "sub_9", customerId: "cus_1" });
  });

  it("treats a customer event's own id as the customer", () => {
    expect(reduceEvent({ ...base, type: "customer.updated", data: { object: { id: "cus_7", object: "customer" } } })).toMatchObject({ customerId: "cus_7" });
  });

  it("keeps the former customer of a detached payment method and the payment method of a mandate", () => {
    const detached = reduceEvent({ ...base, type: "payment_method.detached", data: { object: { id: "pm_1", object: "payment_method", customer: null }, previous_attributes: { customer: "cus_3" } } });
    expect(detached).toMatchObject({ paymentMethodId: "pm_1", customerId: "cus_3" });
    const mandate = reduceEvent({ ...base, type: "mandate.updated", data: { object: { id: "mandate_1", object: "mandate", payment_method: "pm_2" } } });
    expect(mandate).toMatchObject({ paymentMethodId: "pm_2", customerId: null });
  });

  it("uses the checkout session's subscription and ignores a missing org", () => {
    const e = reduceEvent({ ...base, type: "checkout.session.completed", data: { object: { id: "cs_1", object: "checkout.session", customer: "cus_1", subscription: "sub_2" } } });
    expect(e).toMatchObject({ objectId: "cs_1", subscriptionId: "sub_2", metadataOrgId: null });
  });
});
