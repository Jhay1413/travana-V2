import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStripeAccountMode, getStripeConfig, isBillingConfigured, stripeSetupWarning } from "./stripe";

const NAMES = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_VAT_TAX_RATE_ID", "STRIPE_API_HOST", "STRIPE_API_PORT", "STRIPE_API_PROTOCOL"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const n of NAMES) {
    saved[n] = process.env[n];
    delete process.env[n];
  }
});
afterEach(() => {
  for (const n of NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

describe("stripe config", () => {
  it("is not configured without a secret key (blank counts as missing)", () => {
    expect(isBillingConfigured()).toBe(false);
    expect(getStripeConfig()).toBeNull();
    process.env.STRIPE_SECRET_KEY = "   ";
    expect(isBillingConfigured()).toBe(false);
  });

  it("reads the key, webhook secret and VAT rate; the API address is optional", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    process.env.STRIPE_VAT_TAX_RATE_ID = "txr_x";
    expect(isBillingConfigured()).toBe(true);
    expect(getStripeConfig()).toEqual({
      secretKey: "sk_test_x",
      webhookSecret: "whsec_x",
      vatTaxRateId: "txr_x",
      apiHost: null,
      apiPort: null,
      apiProtocol: null,
    });
  });

  it("reads the loopback fake address used by the E2E suite", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_e2e_x";
    process.env.STRIPE_API_HOST = "127.0.0.1";
    process.env.STRIPE_API_PORT = "5056";
    process.env.STRIPE_API_PROTOCOL = "http";
    expect(getStripeConfig()).toMatchObject({ apiHost: "127.0.0.1", apiPort: 5056, apiProtocol: "http" });
  });

  it("tells test from live by the key's prefix only, and nothing for no key or an unknown prefix", () => {
    expect(getStripeAccountMode()).toBeNull();
    process.env.STRIPE_SECRET_KEY = "sk_test_e2e_abc";
    expect(getStripeAccountMode()).toBe("test");
    process.env.STRIPE_SECRET_KEY = "rk_test_abc";
    expect(getStripeAccountMode()).toBe("test");
    process.env.STRIPE_SECRET_KEY = "sk_live_abc";
    expect(getStripeAccountMode()).toBe("live");
    process.env.STRIPE_SECRET_KEY = "something_else";
    expect(getStripeAccountMode()).toBeNull();
  });

  it("warns at startup when a key is set without the VAT rate or the webhook secret, and is quiet otherwise", () => {
    expect(stripeSetupWarning()).toBeNull();
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    expect(stripeSetupWarning()).toContain("STRIPE_VAT_TAX_RATE_ID");
    process.env.STRIPE_VAT_TAX_RATE_ID = "txr_x";
    expect(stripeSetupWarning()).toContain("STRIPE_WEBHOOK_SECRET");
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    expect(stripeSetupWarning()).toBeNull();
  });

  it("ignores a bad port or protocol instead of passing nonsense to the SDK", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_API_PORT = "abc";
    process.env.STRIPE_API_PROTOCOL = "ftp";
    expect(getStripeConfig()).toMatchObject({ apiPort: null, apiProtocol: null });
  });
});
