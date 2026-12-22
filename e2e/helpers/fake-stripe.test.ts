import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { startFakeProviders, type RunningFakeProviders } from "./fake-providers";
import { parseStripeForm } from "./fake-stripe";
import { E2E_STRIPE_SECRET_KEY } from "./env";
import { createStripeGateway } from "../../server/v2/modules/billing/stripe/stripe-gateway";
import { buildStripeEventPayload, signStripePayload } from "./stripe-webhook";

let fake: RunningFakeProviders;
let stripe: Stripe;

beforeAll(async () => {
  fake = await startFakeProviders(0);
  const port = Number(new URL(fake.url).port);
  // The very client settings the server uses (config/stripe.ts + stripe-gateway.ts), pointed at the fake.
  stripe = new Stripe(E2E_STRIPE_SECRET_KEY, { apiVersion: "2026-12-16.endive", host: "127.0.0.1", port, protocol: "http", telemetry: false, maxNetworkRetries: 0 });
});
afterAll(() => fake.close());
beforeEach(() => fake.state.reset());

describe("parseStripeForm", () => {
  it("decodes Stripe's nested bracket encoding", () => {
    expect(parseStripeForm("a=1&b[c]=2&items[0][price]=p&items[0][quantity]=1&items[1][price]=q&pause_collection=")).toEqual({
      a: "1",
      b: { c: "2" },
      items: [{ price: "p", quantity: "1" }, { price: "q" }],
      pause_collection: "",
    });
  });
});

describe("fake Stripe through the real SDK", () => {
  it("refuses a key that is not the e2e test key", async () => {
    const wrong = new Stripe("sk_test_real", { apiVersion: "2026-12-16.endive", host: "127.0.0.1", port: Number(new URL(fake.url).port), protocol: "http", telemetry: false, maxNetworkRetries: 0 });
    await expect(wrong.customers.create({ name: "x" })).rejects.toThrow();
  });

  it("creates a customer and a product + price, and records every call", async () => {
    const c = await stripe.customers.create({ name: "Agency", metadata: { orgId: "o1" } }, { idempotencyKey: "k1" });
    expect(c.id).toMatch(/^cus_fake_/);
    const p = await stripe.products.create({ name: "Pro" });
    const price = await stripe.prices.create({ product: p.id, unit_amount: 9900, currency: "gbp", recurring: { interval: "month" } });
    expect((await stripe.prices.retrieve(price.id)).unit_amount).toBe(9900);
    await stripe.prices.update(price.id, { active: false });
    expect((await stripe.prices.retrieve(price.id)).active).toBe(false);

    const calls = fake.state.calls().filter((x) => x.provider === "stripe");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/customers", idempotencyKey: "k1", status: 200 });
    expect((calls[0]!.body as { metadata: { orgId: string } }).metadata.orgId).toBe("o1");
  });

  it("replays an idempotent write instead of doing it twice", async () => {
    const a = await stripe.customers.create({ name: "Agency" }, { idempotencyKey: "same" });
    const b = await stripe.customers.create({ name: "Agency" }, { idempotencyKey: "same" });
    expect(b.id).toBe(a.id);
  });

  it("checkout -> subscription -> change -> schedule -> pause -> cancel, as the gateway drives it", async () => {
    const cust = await stripe.customers.create({ name: "Agency" });
    const prod = await stripe.products.create({ name: "Pro" });
    const small = await stripe.prices.create({ product: prod.id, unit_amount: 5000, currency: "gbp", recurring: { interval: "month" } });
    const big = await stripe.prices.create({ product: prod.id, unit_amount: 9900, currency: "gbp", recurring: { interval: "month" } });

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: cust.id,
      line_items: [{ price: small.id, quantity: 1 }],
      allowed_payment_method_types: ["card"],
      success_url: "http://x/ok",
      cancel_url: "http://x/no",
      metadata: { orgId: "o1" },
    });
    expect(session.url).toContain("about:blank");
    const control = await fetch(`${fake.url}/__control/stripe/complete-checkout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session.id }) });
    const done = (await control.json()) as { subscription: string };
    const sub = await stripe.subscriptions.retrieve(done.subscription);
    expect(sub.status).toBe("active");
    expect(sub.items.data[0]!.price.id).toBe(small.id);
    expect(sub.items.data[0]!.current_period_end).toBeGreaterThan(sub.items.data[0]!.current_period_start);

    const changed = await stripe.subscriptions.update(sub.id, { items: [{ id: sub.items.data[0]!.id, price: big.id }], proration_behavior: "always_invoice" });
    expect(changed.items.data[0]!.price.id).toBe(big.id);

    const schedule = await stripe.subscriptionSchedules.create({ from_subscription: sub.id });
    await stripe.subscriptionSchedules.update(schedule.id, {
      phases: [
        { items: [{ price: big.id, quantity: 1 }], start_date: schedule.phases[0]!.start_date, end_date: schedule.phases[0]!.end_date },
        { items: [{ price: small.id, quantity: 1 }], duration: { interval: "month", interval_count: 1 } },
      ],
    });
    const withSchedule = await stripe.subscriptions.retrieve(sub.id);
    expect(withSchedule.schedule).toBe(schedule.id);
    const loaded = await stripe.subscriptionSchedules.retrieve(schedule.id);
    expect(loaded.phases).toHaveLength(2);
    await stripe.subscriptionSchedules.release(schedule.id);
    expect((await stripe.subscriptions.retrieve(sub.id)).schedule).toBeNull();

    const paused = await stripe.subscriptions.update(sub.id, { pause_collection: { behavior: "void", resumes_at: 1_900_000_000 } });
    expect(paused.pause_collection?.resumes_at).toBe(1_900_000_000);
    const resumed = await stripe.subscriptions.update(sub.id, { pause_collection: "" });
    expect(resumed.pause_collection).toBeNull();

    const canceling = await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
    expect(canceling.cancel_at_period_end).toBe(true);
  });

  it("serves arranged invoices, promotion codes and payment methods, and credits the customer balance", async () => {
    const cust = await stripe.customers.create({ name: "Agency" });
    await fetch(`${fake.url}/__control/stripe/put`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "payment_method", object: { id: "pm_e2e", customer: cust.id, type: "bacs_debit", bacs_debit: { last4: "1234" } } }),
    });
    const methods = await stripe.customers.listPaymentMethods(cust.id, { type: "bacs_debit" });
    expect(methods.data.map((m) => m.id)).toEqual(["pm_e2e"]);
    expect((await stripe.customers.listPaymentMethods(cust.id, { type: "card" })).data).toHaveLength(0);

    await stripe.customers.createBalanceTransaction(cust.id, { amount: -2500, currency: "gbp" });
    const after = await stripe.customers.retrieve(cust.id);
    expect("balance" in after && after.balance).toBe(-2500);

    await expect(stripe.invoices.retrieve("in_missing")).rejects.toThrow();
  });
});

describe("the server's gateway: scheduled plan changes", () => {
  const put = (kind: string, object: Record<string, unknown>) =>
    fetch(`${fake.url}/__control/stripe/put`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, object }) });

  async function arrange() {
    const gateway = createStripeGateway({ secretKey: E2E_STRIPE_SECRET_KEY, webhookSecret: null, vatTaxRateId: "txr_e2e", apiHost: "127.0.0.1", apiPort: Number(new URL(fake.url).port), apiProtocol: "http" });
    await put("customer", { id: "cus_sched" });
    await put("price", { id: "price_big", unit_amount: 9900, recurring: { interval: "month" }, metadata: { planCode: "growth" } });
    await put("price", { id: "price_small", unit_amount: 5000, recurring: { interval: "month" }, metadata: { planCode: "starter" } });
    await put("subscription", { id: "sub_sched", customer: "cus_sched", priceId: "price_big", metadata: { orgId: "o1" }, discounts: [{ promotion_code: "promo_1" }] });
    return gateway;
  }
  const scheduleUpdates = () =>
    fake.state.calls().filter((c) => c.provider === "stripe" && c.method === "POST" && /^\/v1\/subscription_schedules\/[^/]+$/.test(c.path));

  it("keeps the subscription's discounts and metadata in phase 0 and carries the promotion code into phase 1", async () => {
    const gateway = await arrange();
    await gateway.scheduleSubscriptionChange({ subscriptionId: "sub_sched", newPriceId: "price_small" });

    const body = scheduleUpdates()[0]!.body as { phases: { discounts?: { discount?: string; promotion_code?: string }[]; metadata?: Record<string, string> }[] };
    expect(body.phases[0]!.discounts).toEqual([{ discount: "di_fake_0" }]);
    expect(body.phases[0]!.metadata).toEqual({ orgId: "o1" });
    expect(body.phases[1]!.discounts).toEqual([{ promotion_code: "promo_1" }]);
    expect(body.phases[1]!.metadata).toEqual({ orgId: "o1" });
  });

  it("reads the plan code and interval of the scheduled price from its metadata", async () => {
    const gateway = await arrange();
    await gateway.scheduleSubscriptionChange({ subscriptionId: "sub_sched", newPriceId: "price_small" });
    const sub = await gateway.getSubscription("sub_sched");
    expect(sub.planCode).toBe("growth");
    expect(sub.pendingChange).toMatchObject({ priceId: "price_small", planCode: "starter", interval: "month" });
    expect(sub.scheduleId).not.toBeNull();
    expect(sub.scheduleCurrentPhaseStart).toBeInstanceOf(Date);
  });

  it("scheduling again first releases the earlier schedule", async () => {
    const gateway = await arrange();
    const first = await gateway.scheduleSubscriptionChange({ subscriptionId: "sub_sched", newPriceId: "price_small" });
    const second = await gateway.scheduleSubscriptionChange({ subscriptionId: "sub_sched", newPriceId: "price_small" });
    expect(second).not.toBe(first);
    const released = fake.state.calls().filter((c) => c.path === `/v1/subscription_schedules/${first}/release`);
    expect(released).toHaveLength(1);
    expect((await gateway.getSubscription("sub_sched")).scheduleId).toBe(second);
  });
});

describe("signed webhook helper", () => {
  it("produces a header the SDK accepts with the test secret and rejects with another", () => {
    const payload = buildStripeEventPayload({ id: "evt_1", type: "invoice.paid", object: { id: "in_1", object: "invoice", customer: "cus_1" } });
    const header = signStripePayload(payload);
    expect(() => stripe.webhooks.constructEvent(payload, header, "whsec_e2e_not_a_real_secret")).not.toThrow();
    expect(() => stripe.webhooks.constructEvent(payload, header, "whsec_other")).toThrow();
  });
});
