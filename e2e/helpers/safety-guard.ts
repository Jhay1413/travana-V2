/**
 * Hard stops that keep the E2E suite away from anything real. Pure functions with no
 * imports, so they can be unit-tested by vitest and reused by the launcher and the
 * global setup. Every check throws; nothing here returns "maybe ok".
 */

/** The only database the suite may touch: docker-compose.test.yml (host 55432 -> container 5432). */
export const ALLOWED_DB_HOSTS = ["localhost", "127.0.0.1"] as const;
export const ALLOWED_DB_PORT = "55432";

/** Credentials that must never reach the E2E server (no real SendSeven, OpenAI, email, S3 ...). */
export const FORBIDDEN_ENV_NAMES = [
  "CONNEXA_EMAIL",
  "CONNEXA_PASSWORD",
  "CONVERSATIONS_API_TOKEN",
  "SENDSEVEN_PLATFORM_TOKEN",
  "ONLYSOCIAL_API_KEY",
  "OPENAI_API_KEY",
  "RESEND_API_KEY",
  "AWS_ACCESS_KEY_ID",
  "FACEBOOK_APP_SECRET",
  "FAL_KEY",
  // Not a credential, but it switches on real client texts (departure reminder sweep).
  // Listed so the guard refuses to start the server if it is present at all, even empty.
  "SMS_DEPARTURE_SWEEP_ENABLED",
  // Not a credential either: it switches on the nightly Stripe reconcile, which must never run against the test server.
  "BILLING_RECONCILE_CRON_ENABLED",
  // Not a credential either: it switches on the hourly usage alert emails.
  "USAGE_ALERTS_CRON_ENABLED",
  // Not a credential either: it switches on the daily iSell check run, which calls each agency's Grok webhook.
  "ISELL_CHECK_CRON_ENABLED",
  // Not a credential either: it switches on the 2-minute sweep that wakes the platform Grok routine (on by default in production).
  "ISELL_PLATFORM_WAKE_ENABLED",
  // Not a credential either: it switches on the 2-minute worker that logs in to agencies' real iSell accounts.
  "ISELL_READER_ENABLED",
] as const;

/** The only database name the suite may truncate. */
export const ALLOWED_DB_NAME = "travana_test";

/** Throws unless the name returned by `select current_database()` is the disposable test database. */
export function assertTestDatabaseName(name: string | undefined | null): void {
  if (name !== ALLOWED_DB_NAME) {
    throw new SafetyGuardError(`connected database is "${name ?? "(unknown)"}", not "${ALLOWED_DB_NAME}"; refusing to truncate`);
  }
}

export class SafetyGuardError extends Error {
  constructor(message: string) {
    super(`[e2e safety guard] ${message}`);
    this.name = "SafetyGuardError";
  }
}

/** Throws unless `url` is a postgres URL on localhost / 127.0.0.1 port 55432. */
export function assertSafeDatabaseUrl(url: string | undefined, label = "database url"): void {
  if (!url) throw new SafetyGuardError(`${label} is not set`);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SafetyGuardError(`${label} is not a valid URL`);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new SafetyGuardError(`${label} must be a postgres:// URL`);
  }
  if (!(ALLOWED_DB_HOSTS as readonly string[]).includes(parsed.hostname)) {
    throw new SafetyGuardError(`${label} host "${parsed.hostname}" is not localhost / 127.0.0.1`);
  }
  if (parsed.port !== ALLOWED_DB_PORT) {
    throw new SafetyGuardError(`${label} port "${parsed.port || "(default)"}" is not ${ALLOWED_DB_PORT}`);
  }
}

/**
 * The one SMS login the test server may hold: obviously fake values, and only together with a provider address on
 * this machine (CONNEXA_BASE_URL), so they can never reach the real provider. The loopback fake in
 * helpers/fake-providers.ts answers them.
 */
export const FAKE_CONNEXA_EMAIL = "e2e-fake-connexa@example.invalid";
export const FAKE_CONNEXA_PASSWORD = "e2e-fake-connexa-password-not-real";
const FAKE_LOGIN_NAMES = ["CONNEXA_EMAIL", "CONNEXA_PASSWORD"];

function envValue(env: Record<string, string | undefined>, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** True only for the fake SMS login pointed at a loopback provider address. */
export function isFakeConnexaLogin(env: Record<string, string | undefined>): boolean {
  if (envValue(env, "CONNEXA_EMAIL") !== FAKE_CONNEXA_EMAIL || envValue(env, "CONNEXA_PASSWORD") !== FAKE_CONNEXA_PASSWORD) return false;
  try {
    const host = new URL(envValue(env, "CONNEXA_BASE_URL") ?? "").hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

/** Throws if any forbidden credential name is present (even with an empty value). */
export function assertNoForbiddenEnv(env: Record<string, string | undefined>): void {
  const fakeLogin = isFakeConnexaLogin(env);
  const present = FORBIDDEN_ENV_NAMES.filter(
    (name) => Object.keys(env).some((k) => k.toUpperCase() === name) && !(fakeLogin && FAKE_LOGIN_NAMES.includes(name)),
  );
  if (present.length > 0) {
    throw new SafetyGuardError(`forbidden credential variable(s) set in the server env: ${present.join(", ")}`);
  }
}

/** Throws unless emails go to the console only. */
export function assertConsoleEmail(env: Record<string, string | undefined>): void {
  if (env.EMAIL_PROVIDER !== "console") throw new SafetyGuardError("EMAIL_PROVIDER must be exactly \"console\" in the server env");
}

/** The only Stripe key the test server may hold: obviously fake, and only together with a loopback API address. */
export const E2E_STRIPE_KEY_PREFIX = "sk_test_e2e_";
/** The fake providers' port (env.ts FAKE_PROVIDERS_PORT; a test keeps the two equal). */
export const ALLOWED_STRIPE_PORT = "5056";

/**
 * Throws when a Stripe key is present unless it is an `sk_test_e2e_*` key AND the SDK is pointed at this machine
 * (STRIPE_API_HOST localhost / 127.0.0.1 over http), so the suite can never reach the real Stripe API.
 * No key at all is fine (billing then answers "not configured").
 */
export function assertSafeStripeEnv(env: Record<string, string | undefined>): void {
  const key = envValue(env, "STRIPE_SECRET_KEY");
  if (key === undefined) return;
  if (!key.startsWith(E2E_STRIPE_KEY_PREFIX)) {
    throw new SafetyGuardError(`STRIPE_SECRET_KEY must start with "${E2E_STRIPE_KEY_PREFIX}" in the server env`);
  }
  const host = envValue(env, "STRIPE_API_HOST");
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new SafetyGuardError("STRIPE_API_HOST must be 127.0.0.1 or localhost when a Stripe key is set");
  }
  const port = envValue(env, "STRIPE_API_PORT");
  if (port !== undefined && port !== ALLOWED_STRIPE_PORT) {
    throw new SafetyGuardError(`STRIPE_API_PORT must be ${ALLOWED_STRIPE_PORT} (the loopback fake) when set`);
  }
  if (envValue(env, "STRIPE_API_PROTOCOL") !== "http") {
    throw new SafetyGuardError("STRIPE_API_PROTOCOL must be \"http\" (the loopback fake) when a Stripe key is set");
  }
}

/**
 * Throws when ISELL_BASE_URL is set to anything but this machine: the iSell reader must never be pointed at the real iSell from
 * a test server (a fake iSell on loopback is fine). Unset is fine (the reader worker is off in tests anyway).
 */
export function assertSafeIsellEnv(env: Record<string, string | undefined>): void {
  const raw = envValue(env, "ISELL_BASE_URL");
  if (raw === undefined || raw.trim() === "") return;
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    throw new SafetyGuardError("ISELL_BASE_URL is not a valid URL");
  }
  if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(host)) {
    throw new SafetyGuardError("ISELL_BASE_URL must point at this machine (127.0.0.1 / localhost) in the server env");
  }
}

/** The full check run by the launcher and the global setup. */
export function assertSafeServerEnv(env: Record<string, string | undefined>): void {
  assertSafeDatabaseUrl(env.DATABASE_URL, "DATABASE_URL");
  assertSafeDatabaseUrl(env.NEON_DATABASE_URL, "NEON_DATABASE_URL");
  assertNoForbiddenEnv(env);
  assertConsoleEmail(env);
  assertSafeStripeEnv(env);
  assertSafeIsellEnv(env);
}
