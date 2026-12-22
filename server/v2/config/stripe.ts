/**
 * Stripe settings, read from the environment on every call (so tests can change them).
 *
 *  STRIPE_SECRET_KEY        secret API key (sk_live_... / sk_test_...). Without it billing is "not configured".
 *  STRIPE_WEBHOOK_SECRET    signing secret of the webhook endpoint (whsec_...).
 *  STRIPE_VAT_TAX_RATE_ID   the fixed 20% UK VAT tax rate created once in Stripe (txr_...); put on every subscription.
 *  STRIPE_API_HOST / STRIPE_API_PORT / STRIPE_API_PROTOCOL
 *                           optional; only the E2E suite sets these, to point the SDK at its loopback fake.
 */

export interface StripeConfig {
  secretKey: string;
  webhookSecret: string | null;
  vatTaxRateId: string | null;
  apiHost: string | null;
  apiPort: number | null;
  apiProtocol: "http" | "https" | null;
}

function read(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** The Stripe settings, or null when no secret key is set. */
export function getStripeConfig(): StripeConfig | null {
  const secretKey = read("STRIPE_SECRET_KEY");
  if (!secretKey) return null;
  const port = Number(read("STRIPE_API_PORT"));
  const protocol = read("STRIPE_API_PROTOCOL");
  return {
    secretKey,
    webhookSecret: read("STRIPE_WEBHOOK_SECRET"),
    vatTaxRateId: read("STRIPE_VAT_TAX_RATE_ID"),
    apiHost: read("STRIPE_API_HOST"),
    apiPort: Number.isInteger(port) && port > 0 ? port : null,
    apiProtocol: protocol === "http" || protocol === "https" ? protocol : null,
  };
}

/**
 * Whether the configured key belongs to Stripe's test or live account, from its prefix only (sk_/rk_ + test_/live_).
 * The key itself never leaves the server; callers get just this word. null when no key or an unrecognised one.
 */
export function getStripeAccountMode(): "test" | "live" | null {
  const key = read("STRIPE_SECRET_KEY");
  if (!key) return null;
  if (/^[sr]k_test_/.test(key)) return "test";
  if (/^[sr]k_live_/.test(key)) return "live";
  return null;
}

/**
 * A message for the startup log when Stripe is switched on but charges would carry no VAT (checkout and plan changes then
 * refuse); null when everything needed is set or Stripe is off.
 */
export function stripeSetupWarning(): string | null {
  const config = getStripeConfig();
  if (!config) return null;
  if (!config.vatTaxRateId) return "[billing] STRIPE_SECRET_KEY is set but STRIPE_VAT_TAX_RATE_ID is not: checkout and plan changes are refused until the 20% VAT rate id is configured.";
  if (!config.webhookSecret) return "[billing] STRIPE_SECRET_KEY is set but STRIPE_WEBHOOK_SECRET is not: Stripe webhooks will be refused.";
  return null;
}

/** True when billing can talk to Stripe (a secret key is set). */
export function isBillingConfigured(): boolean {
  return getStripeConfig() !== null;
}
