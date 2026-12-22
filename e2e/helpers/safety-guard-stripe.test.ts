import { describe, expect, it } from "vitest";
import {
  E2E_STRIPE_SECRET_KEY,
  E2E_STRIPE_VAT_TAX_RATE_ID,
  E2E_STRIPE_WEBHOOK_SECRET,
  FAKE_PROVIDERS_PORT,
  buildServerEnv,
} from "./env";
import { ALLOWED_STRIPE_PORT, SafetyGuardError, assertSafeServerEnv, assertSafeStripeEnv } from "./safety-guard";

const fake = { STRIPE_SECRET_KEY: E2E_STRIPE_SECRET_KEY, STRIPE_API_HOST: "127.0.0.1", STRIPE_API_PORT: "5056", STRIPE_API_PROTOCOL: "http" };

describe("assertSafeStripeEnv", () => {
  it("allows no Stripe key at all (billing then says 'not configured')", () => {
    expect(() => assertSafeStripeEnv({})).not.toThrow();
    expect(() => assertSafeStripeEnv({ STRIPE_API_HOST: "api.stripe.com" })).not.toThrow();
  });

  it("allows the fake key pointed at this machine, by IP or by name", () => {
    expect(() => assertSafeStripeEnv(fake)).not.toThrow();
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_HOST: "localhost" })).not.toThrow();
  });

  it.each(["sk_test_51Habc", "sk_live_51Habc", "rk_live_abc", "sk_test_e2e", ""])("refuses a key that is not sk_test_e2e_*: %j", (key) => {
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_SECRET_KEY: key })).toThrow(SafetyGuardError);
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_SECRET_KEY: key })).toThrow(/sk_test_e2e_/);
  });

  it("refuses a missing, remote or look-alike API host", () => {
    const { STRIPE_API_HOST: _h, ...noHost } = fake;
    expect(() => assertSafeStripeEnv(noHost)).toThrow(/STRIPE_API_HOST/);
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_HOST: "api.stripe.com" })).toThrow(/STRIPE_API_HOST/);
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_HOST: "127.0.0.1.evil.com" })).toThrow(/STRIPE_API_HOST/);
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_HOST: "localhost.evil.com" })).toThrow(/STRIPE_API_HOST/);
  });

  it("refuses any API port but the fake's, when one is set", () => {
    expect(ALLOWED_STRIPE_PORT).toBe(String(FAKE_PROVIDERS_PORT));
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_PORT: "443" })).toThrow(/STRIPE_API_PORT/);
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_PORT: "5057" })).toThrow(/STRIPE_API_PORT/);
    const { STRIPE_API_PORT: _port, ...noPort } = fake;
    expect(() => assertSafeStripeEnv(noPort)).not.toThrow();
  });

  it("refuses https or a missing protocol (the fake speaks plain http)", () => {
    expect(() => assertSafeStripeEnv({ ...fake, STRIPE_API_PROTOCOL: "https" })).toThrow(/STRIPE_API_PROTOCOL/);
    const { STRIPE_API_PROTOCOL: _p, ...noProtocol } = fake;
    expect(() => assertSafeStripeEnv(noProtocol)).toThrow(/STRIPE_API_PROTOCOL/);
  });

  it("matches the variable names case-insensitively (Windows env)", () => {
    expect(() => assertSafeStripeEnv({ stripe_secret_key: "sk_live_x", stripe_api_host: "127.0.0.1", stripe_api_protocol: "http" })).toThrow(/sk_test_e2e_/);
  });
});

describe("the test server's Stripe environment", () => {
  const dbOk = { DATABASE_URL: "postgres://postgres:postgres@localhost:55432/travana_test", NEON_DATABASE_URL: "postgres://postgres:postgres@localhost:55432/travana_test", EMAIL_PROVIDER: "console" };

  it("assertSafeServerEnv now refuses a real Stripe key too", () => {
    expect(() => assertSafeServerEnv({ ...dbOk, ...fake })).not.toThrow();
    expect(() => assertSafeServerEnv({ ...dbOk, ...fake, STRIPE_SECRET_KEY: "sk_live_real" })).toThrow(/sk_test_e2e_/);
  });

  it("buildServerEnv gives the server the fake key, secrets and the loopback address, and passes the guard", () => {
    const env = buildServerEnv({ PATH: "/bin" });
    expect(env.STRIPE_SECRET_KEY).toBe(E2E_STRIPE_SECRET_KEY);
    expect(env.STRIPE_WEBHOOK_SECRET).toBe(E2E_STRIPE_WEBHOOK_SECRET);
    expect(env.STRIPE_VAT_TAX_RATE_ID).toBe(E2E_STRIPE_VAT_TAX_RATE_ID);
    expect(env.STRIPE_API_HOST).toBe("127.0.0.1");
    expect(env.STRIPE_API_PORT).toBe(String(FAKE_PROVIDERS_PORT));
    expect(env.STRIPE_API_PROTOCOL).toBe("http");
    expect(() => assertSafeServerEnv(env)).not.toThrow();
  });

  it("buildServerEnv never inherits a real Stripe key from the parent environment", () => {
    const env = buildServerEnv({ PATH: "/bin", STRIPE_SECRET_KEY: "sk_live_real", STRIPE_API_HOST: "api.stripe.com", STRIPE_WEBHOOK_SECRET: "whsec_real" });
    expect(env.STRIPE_SECRET_KEY).toBe(E2E_STRIPE_SECRET_KEY);
    expect(env.STRIPE_API_HOST).toBe("127.0.0.1");
    expect(env.STRIPE_WEBHOOK_SECRET).toBe(E2E_STRIPE_WEBHOOK_SECRET);
  });
});
