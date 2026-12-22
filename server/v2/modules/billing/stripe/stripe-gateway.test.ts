import { describe, expect, it } from "vitest";
import Stripe from "stripe";
import { createStripeGateway, promoFailure, STRIPE_MAX_NETWORK_RETRIES, STRIPE_TIMEOUT_MS } from "./stripe-gateway";

const SECRET = "whsec_unit_test_secret";
const config = { secretKey: "sk_test_e2e_unit", webhookSecret: SECRET, vatTaxRateId: "txr_unit", apiHost: "127.0.0.1", apiPort: 1, apiProtocol: "http" as const };

const payload = JSON.stringify({
  id: "evt_unit",
  object: "event",
  created: 1_800_000_000,
  type: "customer.subscription.updated",
  data: { object: { id: "sub_u", object: "subscription", customer: "cus_u", metadata: { orgId: "o1" } } },
});

describe("stripe gateway without a VAT rate (no network)", () => {
  const noVat = { ...config, vatTaxRateId: null };

  it("refuses every write that charges, with the not-configured 503 and no call to Stripe", async () => {
    const gateway = createStripeGateway(noVat);
    const refused = { statusCode: 503, code: "BILLING_NOT_CONFIGURED", message: expect.stringContaining("VAT") };
    await expect(gateway.createSubscriptionCheckout({ customerId: "cus_1", orgId: "o1", priceId: "price_1", paymentMethodTypes: ["card"], successUrl: "http://x/s", cancelUrl: "http://x/c" })).rejects.toMatchObject(refused);
    await expect(gateway.changeSubscriptionNow({ subscriptionId: "sub_1", newPriceId: "price_2" })).rejects.toMatchObject(refused);
    await expect(gateway.scheduleSubscriptionChange({ subscriptionId: "sub_1", newPriceId: "price_2" })).rejects.toMatchObject(refused);
  });
});

describe("stripe gateway settings", () => {
  it("every Stripe call has a 15 second limit and at most one retry (calls run inside database transactions)", () => {
    expect(STRIPE_TIMEOUT_MS).toBe(15_000);
    expect(STRIPE_MAX_NETWORK_RETRIES).toBe(1);
  });

  it("an invalid-request answer for a promotion code becomes the friendly 400; other errors pass through", () => {
    const invalid = new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", message: "No such promotion code" });
    expect(promoFailure(invalid)).toMatchObject({ statusCode: 400, code: "BILLING_PROMO_INVALID" });
    const other = new Error("network");
    expect(promoFailure(other)).toBe(other);
  });
});

describe("stripe gateway constructEvent (no network)", () => {
  it("accepts a correctly signed payload and reduces it", () => {
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    const event = createStripeGateway(config).constructEvent(Buffer.from(payload), header);
    expect(event).toMatchObject({ id: "evt_unit", type: "customer.subscription.updated", subscriptionId: "sub_u", customerId: "cus_u", metadataOrgId: "o1" });
  });

  it("reduceStoredEvent rebuilds the same event from the stored payload, with no signature", () => {
    const stored = JSON.parse(payload) as Record<string, unknown>;
    const gateway = createStripeGateway(config);
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    const fresh = gateway.constructEvent(Buffer.from(payload), header);
    const rebuilt = gateway.reduceStoredEvent(fresh.payload);
    // The stored copy is the reduced one (no `object` marker), so everything but the payload copy must match.
    expect({ ...rebuilt, payload: null }).toEqual({ ...fresh, payload: null });
    expect(rebuilt.payload.data).toEqual(fresh.payload.data);
    expect(gateway.reduceStoredEvent(stored)).toMatchObject({ id: "evt_unit", subscriptionId: "sub_u", customerId: "cus_u" });
  });

  it("reduceStoredEvent refuses a payload that is not a Stripe event", () => {
    expect(() => createStripeGateway(config).reduceStoredEvent({ nope: true })).toThrowError(expect.objectContaining({ statusCode: 500 }));
  });

  it("rejects a payload signed with another secret as 400", () => {
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_other" });
    expect(() => createStripeGateway(config).constructEvent(Buffer.from(payload), header)).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });

  it("rejects a tampered body as 400", () => {
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect(() => createStripeGateway(config).constructEvent(Buffer.from(payload.replace("sub_u", "sub_x")), header)).toThrowError(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it("answers 503 BILLING_NOT_CONFIGURED when no webhook secret is set", () => {
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect(() => createStripeGateway({ ...config, webhookSecret: null }).constructEvent(Buffer.from(payload), header)).toThrowError(
      expect.objectContaining({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" }),
    );
  });
});
