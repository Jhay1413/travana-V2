/**
 * The iSell booking check. Travana reads iSell ITSELF (read only) with the agency's own login; this suite runs the REAL reader
 * (login, search, Overview, Receipts) against a fake iSell on this machine (helpers/fake-isell.ts, synthetic pages only), so the
 * real iSell is never reachable. Real server and database; nothing leaves the machine.
 *
 *  - The owner saves the agency's iSell login on Integrations: the password is stored encrypted and never shown or returned again,
 *    Test login connects the agency (no Super Admin approval), a refused or locked login and an iSell outage fail cleanly, and
 *    removing the login disconnects. Only the owner can manage it; another agency sees and changes only its own.
 *  - "Check iSell now" (Costings card): refused with the guidance until a login has passed Test login, then stores one reader request
 *    per booking, enforces the 10-minute wait, and says why when the agency is paused.
 *  - "Fill from iSell" (booking form) reads a booking through the real reader: values only (no names or contact details), nothing
 *    written, only GETs after the login, wrong agency / refused login pause the agency, an outage does not.
 *  - Not covered: the background worker (ISELL_READER_ENABLED stays forbidden in the test server), so a requested check is not
 *    fulfilled here; the 7am cron; Super Admin's per-agency iSell tab.
 *  - The last describes below still cover the legacy machine API (Grok push, batch, MCP) that agencies off the reader may use, and
 *    how stored checks become payments.
 */
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { inDays, seedBalanceBooking } from "../helpers/balances";
import {
  FAKE_ISELL_BOOKING_ID,
  FAKE_ISELL_DOWN,
  FAKE_ISELL_HAY,
  FAKE_ISELL_LOCKED,
  FAKE_ISELL_OTHER,
  FAKE_ISELL_PASSWORD,
  FAKE_ISELL_TRADING_NAME,
  FAKE_ISELL_USER,
  fakeIsell,
} from "../helpers/fake-isell";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

const ISELL = "/api/v2/isell";
const REF = "HAY-6765189";

interface TokenResult {
  id: string;
  token: string;
  prefix: string;
}

const minutesAgo = (n: number): string => new Date(Date.now() - n * 60_000).toISOString();

/** A valid spec-2.0 payload for the seeded booking (GBP 2,400 total, travelling in 60 days, due date long past). */
function payload(ref: string, over: { checkedAt?: string; deposit?: number; balance?: number; flags?: string[] } = {}): Record<string, unknown> {
  const deposit = over.deposit ?? 500;
  const balance = over.balance ?? 1900;
  return {
    isell_reference: ref,
    portfolio_id: "93108986",
    account_holder: "Mrs Test Holder",
    hm_booking_reference: "16359427",
    supplier_reference: null,
    checked_at: over.checkedAt ?? minutesAgo(10),
    accommodation: { hotel_name: "Playa Park Zensation", resort: "Corralejo", nights: 7, room_code: null, room_type: "one bedroom apartment", board_basis: "Bed and Breakfast" },
    transfers_included: false,
    flights: {
      outbound: { flight_number: "LS521", departure_airport: "NCL", departure_datetime: "2027-02-20T09:30:00+00:00", arrival_airport: "FUE", arrival_datetime: "2027-02-20T14:10:00+00:00" },
      return: { flight_number: "LS522", departure_airport: "FUE", departure_datetime: "2027-02-27T20:00:00+00:00", arrival_airport: "NCL", arrival_datetime: "2027-02-28T00:35:00+00:00" },
    },
    party: { adults: 2, children: 0, infants: 0, total_passengers: 2 },
    passengers: [
      { title: "Mrs", first_name: "Test", last_name: "Holder", date_of_birth: "1970-01-07", lead: true },
      { title: "Mr", first_name: "Other", last_name: "Holder", date_of_birth: "1973-05-26", lead: false },
    ],
    lead_contact: { email: null, email_source: "none" },
    pricing: { currency: "GBP", gross_package_price: 2400, promo_discount: 0, service_charge: 0, gross_total_price: 2400 },
    departure_date: inDays(60),
    payment_due_date: inDays(-38),
    payments: {
      currency: "GBP",
      deposit_paid: deposit,
      deposit_method: "Cash",
      deposit_date: inDays(-90),
      costings_deposit: 600,
      balance_due: balance,
      balance_status: "overdue",
      direct_debit: false,
    },
    flags: over.flags ?? ["No email address shown on Passengers or Contact tab"],
  };
}

/** An Overview-only check: just what iSell's Overview tab shows (due date long past, travelling in 60 days). */
function overview(ref: string, over: { checkedAt?: string; paid: number; balance: number }): Record<string, unknown> {
  return {
    scope: "overview",
    isell_reference: ref,
    checked_at: over.checkedAt ?? minutesAgo(10),
    departure_date: inDays(60),
    payment_due_date: inDays(-38),
    payments: { currency: "GBP", amount_paid: over.paid, balance_due: over.balance, balance_status: over.balance === 0 ? "paid" : "overdue" },
    pricing: { currency: "GBP", gross_total_price: 2400 },
    flags: [],
  };
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function createToken(page: Page, name = "Grok Bot"): Promise<TokenResult> {
  return dataOf<TokenResult>(await page.request.post("/api/v2/integration-tokens", { data: { name } }), 201);
}

const push = (request: APIRequestContext, token: string, body: unknown): Promise<APIResponse> =>
  request.post(`${ISELL}/checks`, { headers: bearer(token), data: body as object });

const pushBatch = (request: APIRequestContext, token: string, bookings: unknown[]): Promise<APIResponse> =>
  request.post(`${ISELL}/checks/batch`, { headers: bearer(token), data: { bookings } });

/** A live booking of the agent's, tied to a HAY ref. */
async function seedHayBooking(page: Page, w: WorkWorld, ref = REF) {
  const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
  await queryRows(`update booking_table set hays_ref = $2 where id = $1`, [b.bookingId, ref]);
  return b;
}

const holidayUrl = (b: { clientId: string; bookingId: string }) => `/clients/${b.clientId}?holiday=booking:${b.bookingId}`;

const SETTINGS = "/api/v2/isell-settings";
const CREDENTIALS = `${SETTINGS}/credentials`;
const IMPORTS = "/api/v2/isell-imports";
const LOGIN_NEEDED = "Save your iSell login on Integrations to switch on iSell checks";

interface CredentialsView {
  hasCredentials: boolean;
  usernameHint: string | null;
  setAt: string | null;
  setBy: string | null;
  status: string;
  pausedReason: string | null;
  tradingNameSeen: string | null;
  tradingNameExpected: string | null;
  /** Only on a Test login reply. */
  ok?: boolean;
  errorCode?: string | null;
}

const saveLogin = (page: Page, username: string = FAKE_ISELL_USER, password: string = FAKE_ISELL_PASSWORD): Promise<CredentialsView> =>
  page.request.put(CREDENTIALS, { data: { username, password } }).then((res) => dataOf<CredentialsView>(res, 200));
const testLogin = (page: Page): Promise<CredentialsView> => page.request.post(`${SETTINGS}/test-login`).then((res) => dataOf<CredentialsView>(res, 200));
const readLogin = (page: Page): Promise<CredentialsView> => page.request.get(CREDENTIALS).then((res) => dataOf<CredentialsView>(res, 200));
const previewFill = (page: Page, hayRef: string): Promise<APIResponse> => page.request.post(`${IMPORTS}/preview`, { data: { hays_ref: hayRef } });

/** Saves the fake iSell login and passes Test login (the agency is then connected to the reader). Signed in as the owner. */
async function connectIsell(page: Page, username: string = FAKE_ISELL_USER): Promise<CredentialsView> {
  await saveLogin(page, username);
  const result = await testLogin(page);
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, status: "connected" });
  return result;
}

/** 401 or 403: refused, never a success and never a crash. */
function expectRefused(res: APIResponse, label: string): void {
  expect([401, 403], `${label} -> ${res.status()}`).toContain(res.status());
}

test.describe("iSell booking check: the agency's own iSell login on Integrations", () => {
  test("the owner saves a login that is never shown again, passes Test login against iSell, and removes it", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");
    const card = page.getByTestId("isell-login-card");
    await expect(page.getByTestId("isell-check-section")).toBeVisible({ timeout: 90_000 });
    await expect(card).toHaveAttribute("data-login-state", "not-set");
    await expect(page.getByTestId("isell-login-intro")).toContainText("never shown again");
    // The old Grok Bot cards are gone from the page.
    await expect(page.getByTestId("isell-tokens-list")).toHaveCount(0);
    await expect(page.getByTestId("isell-own-grok-guide")).toHaveCount(0);

    // Both fields are needed.
    await page.getByTestId("button-isell-login-save").click();
    await expect(page.getByTestId("isell-login-form-error")).toHaveText("Enter the iSell username");
    await page.getByTestId("input-isell-username").fill(FAKE_ISELL_USER);
    await page.getByTestId("button-isell-login-save").click();
    await expect(page.getByTestId("isell-login-form-error")).toHaveText("Enter the iSell password");
    await page.getByTestId("input-isell-password").fill(FAKE_ISELL_PASSWORD);
    await page.getByTestId("button-isell-login-save").click();

    // Saved: only a hint of the username, who saved it and when. No field is filled with the saved values.
    await expect(card).toHaveAttribute("data-login-state", "saved");
    await expect(page.getByTestId("isell-login-status")).toHaveText("Not tested yet");
    await expect(page.getByTestId("isell-login-hint")).toContainText("e2***r");
    await expect(page.getByTestId("isell-login-saved")).toContainText("Saved");
    await expect(page.getByTestId("input-isell-password")).toHaveCount(0);
    await expect(page.getByTestId("input-isell-username")).toHaveCount(0);

    // Test login logs in to (the fake) iSell and learns the trading name.
    await page.getByTestId("button-isell-test-login").click();
    const result = page.getByTestId("isell-test-result");
    await expect(result).toHaveAttribute("data-ok", "true", { timeout: 30_000 });
    await expect(result).toHaveText(`Logged in as ${FAKE_ISELL_TRADING_NAME}`);
    await expect(page.getByTestId("isell-login-status")).toHaveText("Connected");

    // After a reload nothing secret is anywhere on the page, in the markup or in the API answer.
    await page.reload();
    await expect(page.getByTestId("isell-login-status")).toHaveText("Connected", { timeout: 90_000 });
    const markup = await page.content();
    expect(markup).not.toContain(FAKE_ISELL_PASSWORD);
    expect(markup).not.toContain(FAKE_ISELL_USER);
    const raw = await (await page.request.get(CREDENTIALS)).text();
    expect(raw).not.toContain(FAKE_ISELL_PASSWORD);
    expect(raw).not.toContain(FAKE_ISELL_USER);
    expect(JSON.parse(raw).data).toMatchObject({ hasCredentials: true, usernameHint: "e2***r", status: "connected", tradingNameSeen: FAKE_ISELL_TRADING_NAME });
    expect(JSON.parse(raw).data).not.toHaveProperty("password");
    expect(JSON.parse(raw).data).not.toHaveProperty("username");
    expect(await (await page.request.get(SETTINGS)).text()).not.toContain(FAKE_ISELL_PASSWORD);

    // The password is stored encrypted, never in the clear.
    const stored = await queryRows<{ username_enc: string | null; password_enc: string | null }>(
      `select username_enc, password_enc from org_isell_settings where org_id = $1`,
      [w.agency.orgId],
    );
    expect(stored).toHaveLength(1);
    expect(stored[0].password_enc).toBeTruthy();
    expect(stored[0].password_enc).not.toContain(FAKE_ISELL_PASSWORD);
    expect(stored[0].username_enc).not.toContain(FAKE_ISELL_USER);

    // Remove asks first, then the card is empty again and the connection is gone.
    await page.getByTestId("button-isell-remove-login").click();
    await page.getByTestId("button-isell-remove-cancel").click();
    await expect(card).toHaveAttribute("data-login-state", "saved");
    await page.getByTestId("button-isell-remove-login").click();
    await page.getByTestId("button-isell-remove-confirm").click();
    await expect(card).toHaveAttribute("data-login-state", "not-set");
    expect(await readLogin(page)).toMatchObject({ hasCredentials: false, usernameHint: null, status: "not_connected" });
  });

  test("a refused login is reported in plain words, and an agency that is not connected yet is not paused", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("isell-login-card")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("input-isell-username").fill(FAKE_ISELL_USER);
    await page.getByTestId("input-isell-password").fill("not-the-password");
    await page.getByTestId("button-isell-login-save").click();
    await expect(page.getByTestId("isell-login-card")).toHaveAttribute("data-login-state", "saved");

    await page.getByTestId("button-isell-test-login").click();
    const result = page.getByTestId("isell-test-result");
    await expect(result).toHaveAttribute("data-ok", "false", { timeout: 30_000 });
    await expect(result).toHaveText("iSell refused the username or password.");
    await expect(page.getByTestId("isell-login-status")).toHaveText("Not tested yet");
    expect(await readLogin(page)).toMatchObject({ hasCredentials: true, status: "not_connected", pausedReason: null, tradingNameSeen: null });
  });

  test("a locked login and an iSell outage fail cleanly (200 with the reason, nothing breaks), and Test login is limited to 3 tries", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);

    await saveLogin(page, FAKE_ISELL_LOCKED);
    expect(await testLogin(page)).toMatchObject({ ok: false, errorCode: "locked", status: "not_connected" });

    // iSell answering 503: a "try again later" reason, not a refusal of the login.
    await saveLogin(page, FAKE_ISELL_DOWN);
    expect(await testLogin(page)).toMatchObject({ ok: false, errorCode: "http_5xx", status: "not_connected", pausedReason: null });

    await saveLogin(page, FAKE_ISELL_USER, "not-the-password");
    expect(await testLogin(page)).toMatchObject({ ok: false, errorCode: "bad_login" });

    const fourth = await page.request.post(`${SETTINGS}/test-login`);
    expect(fourth.status()).toBe(429);
    expect(await fourth.text()).toContain("Test login was tried too often");

    // Nothing about the login leaked into any answer.
    expect(JSON.stringify(await readLogin(page))).not.toContain("not-the-password");
  });

  test("saving a login validates it and refuses an unknown field; only the owner can manage it", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    expect((await page.request.put(CREDENTIALS, { data: { username: "", password: "x" } })).status()).toBe(400);
    expect((await page.request.put(CREDENTIALS, { data: { username: "someone", password: "" } })).status()).toBe(400);
    expect((await page.request.put(CREDENTIALS, { data: { username: "someone", password: "p".repeat(51) } })).status()).toBe(400);
    // An unknown key (a stray "token", "secret", ...) is refused, not ignored.
    expect((await page.request.put(CREDENTIALS, { data: { username: "someone", password: "x", token: "y" } })).status()).toBe(400);
    expect((await readLogin(page)).hasCredentials).toBe(false);
    // Test login with nothing saved is a clear 409, not a crash.
    const none = await page.request.post(`${SETTINGS}/test-login`);
    expect(none.status()).toBe(409);

    await saveLogin(page);
    for (const who of [w.agent, w.manager1, w.smm, w.referral, w.homeworker]) {
      await signIn(page, who.email);
      expectRefused(await page.request.get(CREDENTIALS), "GET credentials");
      expectRefused(await page.request.put(CREDENTIALS, { data: { username: "x", password: "y" } }), "PUT credentials");
      expectRefused(await page.request.delete(CREDENTIALS), "DELETE credentials");
      expectRefused(await page.request.post(`${SETTINGS}/test-login`), "POST test-login");
      expectRefused(await page.request.get(SETTINGS), "GET settings");
    }
    // Staff could not touch it: the owner's login is still there.
    await signIn(page, w.admin.email);
    expect(await readLogin(page)).toMatchObject({ hasCredentials: true, usernameHint: "e2***r" });
  });

  test("another agency sees and changes only its own login, and cannot reach this agency's through the Super Admin routes", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await saveLogin(page);

    await signIn(page, w.foreign.admin.email);
    expect(await readLogin(page)).toMatchObject({ hasCredentials: false, usernameHint: null });
    const theirs = `/api/v2/platform-admin/organizations/${w.agency.orgId}/isell`;
    expectRefused(await page.request.get(`${theirs}/credentials`), "platform GET credentials");
    expectRefused(await page.request.put(`${theirs}/credentials`, { data: { username: "x", password: "y" } }), "platform PUT credentials");
    expectRefused(await page.request.delete(`${theirs}/credentials`), "platform DELETE credentials");
    expectRefused(await page.request.post(`${theirs}/test-login`), "platform test-login");

    // Saving and removing here touches only the foreign agency.
    expect(await saveLogin(page, FAKE_ISELL_LOCKED)).toMatchObject({ hasCredentials: true, usernameHint: "e2***d" });
    await page.request.delete(CREDENTIALS);
    expect((await readLogin(page)).hasCredentials).toBe(false);
    await signIn(page, w.admin.email);
    expect(await readLogin(page)).toMatchObject({ hasCredentials: true, usernameHint: "e2***r" });
  });
});

test.describe("iSell booking check: a push shows on the booking", () => {
  test("a check for a booking with a matching HAY ref shows the figures, the comparison and the flags", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    const res = await push(page.request, t.token, payload(REF));
    expect(res.status(), await res.text()).toBe(201);
    const body = (await res.json()) as { isell_reference: string; status: string; flags: string[] };
    expect(body).toMatchObject({ isell_reference: REF, status: "created" });
    expect(body.flags).toContain("costings_deposit_mismatch");
    // Nothing personal comes back.
    expect(JSON.stringify(body)).not.toMatch(/Holder|1970/);

    await page.goto(holidayUrl(b));
    const panel = page.getByTestId("card-isell-check");
    await expect(panel).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-isell-status")).toHaveText("Balance overdue £1,900");
    await expect(page.getByTestId("text-isell-deposit")).toContainText("£500 by Cash");
    await expect(page.getByTestId("text-isell-balance")).toHaveText("£1,900");
    await expect(page.getByTestId("text-isell-email")).toContainText("No email address");
    // iSell is the source of truth for payments: the £500 deposit was recorded on our side from this check, so the paid and
    // still-to-pay lines agree with iSell's (the total and our default due date match the payload too).
    await expect(page.getByTestId("row-isell-compare-total")).toHaveAttribute("data-differs", "false");
    await expect(page.getByTestId("row-isell-compare-paid")).toHaveAttribute("data-differs", "false");
    await expect(page.getByTestId("row-isell-compare-stillToPay")).toHaveAttribute("data-differs", "false");
    await expect(page.getByTestId("text-isell-differs")).toHaveCount(0);
    await expect(page.getByTestId("list-isell-flags")).toContainText("Costings deposit differs");
    await expect(page.getByTestId("list-isell-flags")).toContainText("No email address shown");
    await expect(panel).not.toContainText("Mrs Test Holder");

    // A second, newer check is kept as history; the latest figures change.
    const newer = await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(1), deposit: 2400, balance: 0, flags: [] }));
    expect(newer.status(), await newer.text()).toBe(200);
    await page.reload();
    await expect(page.getByTestId("text-isell-status")).toHaveText("Paid", { timeout: 90_000 });
    await page.getByTestId("button-isell-history").click();
    await expect(page.getByTestId("list-isell-history").locator("[data-testid^='row-isell-history-']")).toHaveCount(2);
  });

  test("an Overview-only check is stored and shown, and records the paid amount as a payment", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    const res = await push(page.request, t.token, overview(REF, { paid: 500, balance: 1900 }));
    expect(res.status(), await res.text()).toBe(201);
    expect(await res.json()).toMatchObject({ isell_reference: REF, status: "created" });

    await page.goto(holidayUrl(b));
    await expect(page.getByTestId("card-isell-check")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-isell-status")).toHaveText("Balance overdue £1,900");
    await expect(page.getByTestId("text-isell-deposit")).toContainText("£500");
    await expect(page.getByTestId("text-isell-balance")).toHaveText("£1,900");
    // No booking details were read: no hotel, passengers or email rows, and the note says so.
    await expect(page.getByTestId("text-isell-details-note")).toHaveText("Overview check only — no booking details read");
    await expect(page.getByTestId("text-isell-hotel")).toHaveCount(0);
    await expect(page.getByTestId("text-isell-party")).toHaveCount(0);
    // The paid amount became a "From iSell" payment, so our paid line agrees with iSell's.
    await expect(page.getByTestId("row-isell-compare-paid")).toHaveAttribute("data-differs", "false");
    await expect(page.getByTestId("row-isell-compare-stillToPay")).toHaveAttribute("data-differs", "false");
  });

  test("after a full check, a newer Overview check updates the money but keeps the booking details from the full one", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(30) }))).status()).toBe(201);
    const res = await pushBatch(page.request, t.token, [overview(REF, { paid: 2400, balance: 0, checkedAt: minutesAgo(1) })]);
    expect(res.status(), await res.text()).toBe(200);
    expect(JSON.stringify(await res.json())).toContain("updated");

    await page.goto(holidayUrl(b));
    await expect(page.getByTestId("text-isell-status")).toHaveText("Paid", { timeout: 90_000 });
    await expect(page.getByTestId("text-isell-balance")).toHaveText("£0");
    await expect(page.getByTestId("text-isell-hotel")).toContainText("Playa Park Zensation");
    await expect(page.getByTestId("text-isell-details-note")).toContainText("Booking details from the full check on");
    await page.getByTestId("button-isell-history").click();
    const history = page.getByTestId("list-isell-history").locator("[data-testid^='row-isell-history-']");
    await expect(history).toHaveCount(2);
    await expect(history.first()).toContainText("Overview");
  });

  test("a booking with no check shows the empty state", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await page.goto(holidayUrl(b));
    await expect(page.getByTestId("text-isell-empty")).toBeVisible({ timeout: 90_000 });
  });

  test("a stale check (older than the stored one) is refused with 409 and changes nothing", async ({ page }) => {
    const w = await workWorld(page);
    await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(5) }))).status()).toBe(201);
    const stale = await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(30) }));
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "ISELL_CHECK_STALE" });
  });

  test("a payload with failing fields is a 400 that lists them", async ({ page }) => {
    const w = await workWorld(page);
    await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    const bad = payload(REF);
    (bad.payments as Record<string, unknown>).balance_due = -5;
    const res = await push(page.request, t.token, bad);
    expect(res.status()).toBe(400);
    const json = (await res.json()) as { errors?: { path: string }[]; details?: { errors?: { path: string }[] } };
    const paths = (json.errors ?? json.details?.errors ?? []).map((e) => e.path);
    expect(paths).toContain("payments.balance_due");
  });
});

test.describe("iSell booking check: batch and other agencies", () => {
  test("a batch answers per item: created, unmatched and invalid, then stale on a replay", async ({ page }) => {
    const w = await workWorld(page);
    await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    const first = await pushBatch(page.request, t.token, [payload(REF, { checkedAt: minutesAgo(10) }), payload("HAY-9999999"), { isell_reference: "not-a-ref" }]);
    expect(first.status(), await first.text()).toBe(200);
    const { results } = (await first.json()) as { results: { isell_reference: string | null; status: string }[] };
    expect(results.map((r) => r.status)).toEqual(["created", "unmatched", "invalid"]);
    expect(results[0].isell_reference).toBe(REF);

    const replay = await pushBatch(page.request, t.token, [payload(REF, { checkedAt: minutesAgo(60) })]);
    const stale = (await replay.json()) as { results: { status: string }[] };
    expect(stale.results.map((r) => r.status)).toEqual(["stale"]);
  });

  test("another agency's token cannot attach to this agency's booking (unmatched), and its panel stays empty", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.foreign.admin.email);
    const foreignToken = await createToken(page, "Foreign Grok");

    const single = await push(page.request, foreignToken.token, payload(REF));
    expect(single.status()).toBe(404);
    expect(await single.json()).toMatchObject({ code: "ISELL_BOOKING_NOT_FOUND" });
    const batch = await pushBatch(page.request, foreignToken.token, [payload(REF)]);
    expect(((await batch.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(["unmatched"]);

    await signIn(page, w.admin.email);
    const panel = await page.request.get(`/api/v2/bookings/${b.bookingId}/isell-checks`);
    expect(panel.status(), await panel.text()).toBe(200);
    expect(((await panel.json()) as { data: { latest: unknown } }).data.latest).toBeNull();

    // And the foreign agency's own staff cannot read this booking's checks.
    await signIn(page, w.foreign.admin.email);
    expect((await page.request.get(`/api/v2/bookings/${b.bookingId}/isell-checks`)).status()).toBeGreaterThanOrEqual(403);
  });
});

test.describe("iSell booking check: MCP connector", () => {
  const mcp = (request: APIRequestContext, method: string, token: string | null, params?: unknown): Promise<APIResponse> =>
    request.post(`${ISELL}/mcp`, {
      headers: { Accept: "application/json, text/event-stream", ...(token ? bearer(token) : {}) },
      data: { jsonrpc: "2.0", id: 1, method, params },
    });

  test("tools/list returns the three tools with a token, and a call without one is 401", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    const list = await mcp(page.request, "tools/list", t.token);
    expect(list.status(), await list.text()).toBe(200);
    const body = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((x) => x.name).sort()).toEqual(["list_pending_checks", "submit_booking_check", "submit_booking_checks_batch"]);

    const anon = await mcp(page.request, "tools/list", null);
    expect(anon.status()).toBe(401);

    // Connector apps probe OAuth discovery first: a JSON 404 (never the app's HTML page) makes them use the Bearer header.
    for (const probe of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/v2/isell/mcp", "/.well-known/oauth-authorization-server"]) {
      const res = await page.request.get(probe);
      expect(res.status(), probe).toBe(404);
      expect(res.headers()["content-type"] ?? "", probe).toContain("application/json");
    }

    const pending = await mcp(page.request, "tools/call", t.token, { name: "list_pending_checks", arguments: {} });
    expect(pending.status()).toBe(200);
    const result = (await pending.json()) as { result: { isError?: boolean; content: { text: string }[] } };
    expect(result.result.isError).toBeFalsy();
    expect(JSON.parse(result.result.content[0].text)).toEqual({ checks: [] });
  });

  test("submit_booking_check stores a check for the token's agency; a bad payload is a tool error, not a 500", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    const ok = await mcp(page.request, "tools/call", t.token, { name: "submit_booking_check", arguments: payload(REF) });
    expect(ok.status()).toBe(200);
    const okBody = (await ok.json()) as { result: { isError?: boolean; content: { text: string }[] } };
    expect(okBody.result.isError).toBeFalsy();
    expect(JSON.parse(okBody.result.content[0].text)).toMatchObject({ isell_reference: REF, status: "created" });

    const bad = await mcp(page.request, "tools/call", t.token, { name: "submit_booking_check", arguments: { isell_reference: "nope" } });
    expect(bad.status()).toBe(200);
    expect(((await bad.json()) as { result: { isError?: boolean } }).result.isError).toBe(true);

    const panel = await page.request.get(`/api/v2/bookings/${b.bookingId}/isell-checks`);
    expect(((await panel.json()) as { data: { latest: { haysRef: string } | null } }).data.latest?.haysRef).toBe(REF);
  });
});

test.describe("iSell booking check: the Costings card and \"Check iSell now\"", () => {
  const openCostings = async (page: Page, b: { clientId: string; bookingId: string }) => {
    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell")).toBeVisible({ timeout: 90_000 });
  };
  const requestUrl = (bookingId: string) => `/api/v2/bookings/${bookingId}/isell-checks/request`;

  test("under Total package cost the card shows iSell's deposit and balance after a push, and 'Not checked yet' before", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    await openCostings(page, b);
    await expect(page.getByTestId("costings-isell-checked")).toHaveText("Not checked yet");
    await expect(page.getByTestId("costings-isell-deposit")).toHaveCount(0);

    expect((await push(page.request, t.token, payload(REF))).status()).toBe(201);
    await openCostings(page, b);
    await expect(page.getByTestId("costings-isell-deposit")).toContainText("£500");
    await expect(page.getByTestId("costings-isell-deposit")).toContainText("by Cash");
    await expect(page.getByTestId("costings-isell-balance")).toContainText("£1,900");
    await expect(page.getByTestId("costings-isell-status")).toHaveText("Balance overdue £1,900");
    await expect(page.getByTestId("costings-isell-balance")).toContainText("iSell due date");
    await expect(page.getByTestId("costings-isell-checked")).toContainText("Checked");
    // The figures sit directly below the "Total package cost" row.
    const card = page.getByTestId("holiday-money-card");
    await expect(card).toContainText("Total package cost");
    await expect(card).toContainText("Deposit paid (iSell)");
  });

  test("without a saved login the button is disabled with the guidance, and the API refuses (409 ISELL_LOGIN_NEEDED)", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await openCostings(page, b);
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled();
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", LOGIN_NEEDED);
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_LOGIN_NEEDED", message: LOGIN_NEEDED });

    // A login that is saved but has not passed Test login is not enough either, and nothing is read from iSell.
    await saveLogin(page);
    const still = await page.request.post(requestUrl(b.bookingId));
    expect(still.status()).toBe(409);
    expect(await still.json()).toMatchObject({ code: "ISELL_LOGIN_NEEDED" });
    await openCostings(page, b);
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled();
  });

  test("with a connected login the button asks Travana's own reader: 'Requested N min ago', a second press is refused", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await connectIsell(page);

    await openCostings(page, b);
    const button = page.getByTestId("button-check-isell-now");
    await expect(button).toHaveText("Check iSell now");
    await expect(button).toBeEnabled();
    await button.click();
    await expect(button).toHaveText(/Requested \d+ min ago/, { timeout: 30_000 });
    await expect(button).toBeDisabled();
    await expect(page.getByTestId("costings-isell-checked")).toContainText("Check requested");

    // One open manual request is stored for the booking, to be read by the reader (no Grok, no token, nothing dispatched).
    // "Open" = not fulfilled yet (the table has no status column; fulfilled_at is set when a check answers it).
    const rows = await queryRows<{ reason: string; fulfilled_at: string | null; dispatch_status: string | null }>(
      `select reason, fulfilled_at, dispatch_status from booking_isell_check_requests where booking_id = $1`,
      [b.bookingId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: "manual", fulfilled_at: null, dispatch_status: "reader" });

    // A second press (through the API) inside 10 minutes is refused with the wait.
    const again = await page.request.post(requestUrl(b.bookingId));
    expect(again.status()).toBe(409);
    const refusal = (await again.json()) as { code: string; retryAfter: number };
    expect(refusal.code).toBe("ISELL_RECENTLY_REQUESTED");
    expect(refusal.retryAfter).toBeGreaterThan(0);
    expect(refusal.retryAfter).toBeLessThanOrEqual(600);
    expect(await queryRows(`select 1 from booking_isell_check_requests where booking_id = $1`, [b.bookingId])).toHaveLength(1);
  });

  test("any staff who can read the booking can request; the API answers 201 {dispatched:false, dispatchStatus:'reader'}", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    await signIn(page, w.agent.email);
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status(), await res.text()).toBe(201);
    const data = ((await res.json()) as { data: { requestedAt: string; dispatched: boolean; dispatchStatus: string } }).data;
    expect(data).toMatchObject({ dispatched: false, dispatchStatus: "reader" });
    expect(Number.isNaN(Date.parse(data.requestedAt))).toBe(false);
  });

  test("a paused agency (iSell showed another agency's name) cannot be asked: the button says why and the API is 409 ISELL_PLATFORM_PAUSED", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await connectIsell(page, FAKE_ISELL_OTHER);
    // The login signs in, but iSell's pages for HAY-1000001 show another trading name: the read fails closed and pauses the agency.
    const res = await previewFill(page, FAKE_ISELL_HAY);
    expect(res.status(), await res.text()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_WRONG_AGENCY" });
    expect(await readLogin(page)).toMatchObject({ status: "paused", pausedReason: "wrong_agency" });

    await openCostings(page, b);
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled();
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", /belongs to another agency/);
    const refused = await page.request.post(requestUrl(b.bookingId));
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "ISELL_PLATFORM_PAUSED" });

    // The owner's card says the same, in plain words.
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("isell-login-status")).toHaveText("Paused", { timeout: 90_000 });
    await expect(page.getByTestId("isell-login-meaning")).toContainText("belongs to a different agency");
  });

  test("a booking with no HAY reference cannot be checked: disabled button, 409 ISELL_NOT_CHECKABLE", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w, "HAYS-1");
    await signIn(page, w.admin.email);
    await createToken(page);
    await openCostings(page, b);
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled();
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", "Add a HAY reference to this booking first");
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_NOT_CHECKABLE", reason: "no_hays_ref" });
  });

  test("another agency cannot request a check for this booking", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.foreign.admin.email);
    await createToken(page, "Foreign");
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status()).toBeGreaterThanOrEqual(403);
    expect(res.status()).toBeLessThan(500);
  });
});

test.describe("iSell booking check: \"Fill from iSell\" reads a booking from (the fake) iSell, read only", () => {
  test("a connected agency reads HAY-1000001: the form values come back, no names or contact details, nothing is written, and only GETs follow the login", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const before = await fakeIsell.requests();
    const bookingsBefore = await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where hays_ref = $1`, [FAKE_ISELL_HAY]);

    // Not ready yet: visible but blocked, and a read is refused with the reason.
    expect(await dataOf<{ visible: boolean; block: { code: string } | null }>(await page.request.get(`${IMPORTS}/availability`), 200)).toMatchObject({
      visible: true,
      block: { code: "ISELL_LOGIN_NEEDED" },
    });
    const blocked = await previewFill(page, FAKE_ISELL_HAY);
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: "ISELL_IMPORT_READER_NOT_READY" });

    await connectIsell(page);
    expect(await dataOf<{ visible: boolean; block: unknown }>(await page.request.get(`${IMPORTS}/availability`), 200)).toEqual({ visible: true, block: null });

    const res = await previewFill(page, FAKE_ISELL_HAY);
    const text = await res.text();
    expect(res.status(), text).toBe(200);
    const data = (JSON.parse(text) as { data: { hayRef: string; isellBookingId: string; alreadyInTravana: unknown; form: Record<string, unknown>; unresolved: unknown[] } }).data;
    expect(data).toMatchObject({ hayRef: FAKE_ISELL_HAY, isellBookingId: FAKE_ISELL_BOOKING_ID, alreadyInTravana: null });
    expect(Object.keys(data.form).length).toBeGreaterThan(0);
    // Passenger names and contact details never come back.
    expect(text).not.toContain("Test Customer");
    expect(text).not.toContain("test.customer@example.test");
    expect(text).not.toContain("07700 900001");

    // Read only: no booking, nothing from iSell stored in the catalogue beyond what the agency asked for.
    expect(await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where hays_ref = $1`, [FAKE_ISELL_HAY])).toEqual(bookingsBefore);

    // The reader signed in once and then only read pages (GET); the one POST in the whole record per login is the login form.
    const after = (await fakeIsell.requests()).filter((r) => r.seq > before.length);
    expect(after.length).toBeGreaterThan(0);
    for (const r of after) {
      if (r.method === "POST") expect(r.path).toBe("/extranet/login.pl");
      else expect(r.method).toBe("GET");
    }
    expect(after.some((r) => r.path === "/backoffice/bofinancial.pl")).toBe(true);
    expect(after.some((r) => r.path === "/backoffice/boportfolios.pl")).toBe(true);
  });

  test("a HAY iSell does not have is a clean 404 and leaves the agency connected; a bad HAY is a 400", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    const missing = await previewFill(page, "HAY-1999999");
    expect(missing.status(), await missing.text()).toBe(404);
    expect(await missing.json()).toMatchObject({ code: "ISELL_BOOKING_NOT_FOUND" });
    expect((await previewFill(page, "not a hay")).status()).toBe(400);
    expect(await readLogin(page)).toMatchObject({ status: "connected", pausedReason: null });
  });

  test("when iSell is down the read fails cleanly (503 ISELL_UNAVAILABLE) and the agency is not paused for it", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    // A new login drops the saved session; the next read logs in again and iSell answers 503.
    await saveLogin(page, FAKE_ISELL_DOWN);
    const res = await previewFill(page, FAKE_ISELL_HAY);
    expect(res.status(), await res.text()).toBe(503);
    expect(await res.json()).toMatchObject({ code: "ISELL_UNAVAILABLE" });
    expect(await readLogin(page)).toMatchObject({ pausedReason: null });
    expect((await readLogin(page)).status).not.toBe("paused");
  });

  test("a refused login during a read pauses the agency with the plain reason; saving a new login and passing Test login brings it back", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    await saveLogin(page, FAKE_ISELL_USER, "changed-in-isell");
    const res = await previewFill(page, FAKE_ISELL_HAY);
    expect(res.status(), await res.text()).toBe(502);
    expect(await res.json()).toMatchObject({ code: "ISELL_READ_FAILED" });
    expect(await readLogin(page)).toMatchObject({ status: "paused", pausedReason: "bad_login" });

    // The booking form says why (blocked, with the reason) instead of trying again.
    const blocked = await previewFill(page, FAKE_ISELL_HAY);
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: "ISELL_IMPORT_READER_NOT_READY", reason: "ISELL_PLATFORM_PAUSED" });

    await saveLogin(page);
    expect(await testLogin(page)).toMatchObject({ ok: true, status: "connected", pausedReason: null });
    expect((await previewFill(page, FAKE_ISELL_HAY)).status()).toBe(200);
  });

  test("staff roles: shop staff can read, homeworkers and referral agents are refused, another agency without a login is blocked", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    for (const who of [w.agent, w.manager1]) {
      await signIn(page, who.email);
      expect((await previewFill(page, FAKE_ISELL_HAY)).status(), who.email).toBe(200);
    }
    for (const who of [w.homeworker, w.referral]) {
      await signIn(page, who.email);
      expectRefused(await previewFill(page, FAKE_ISELL_HAY), `preview as ${who.email}`);
    }
    // The other agency has no login: it cannot read through this agency's connection.
    await signIn(page, w.foreign.admin.email);
    const res = await previewFill(page, FAKE_ISELL_HAY);
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_IMPORT_READER_NOT_READY" });
  });

  test("in the booking form 'Fill from iSell' is disabled until iSell is connected, then fills the form and leaves Save to the staff", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const client = await apiCreateClient(page.request);
    const bookingsBefore = await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where hays_ref = $1`, [FAKE_ISELL_HAY]);
    const openForm = async () => {
      await page.goto(`/clients/${client.id}`);
      await page.getByTestId("client-index-create").click();
      await page.getByTestId("client-index-create-booking").click();
      const popup = page.getByTestId("booking-create-drawer");
      await expect(popup).toBeVisible({ timeout: 90_000 });
      return popup;
    };

    // Not connected: the button shows but is disabled.
    let popup = await openForm();
    await expect(popup.getByTestId("fill-from-isell")).toBeVisible();
    await expect(popup.getByTestId("fill-from-isell")).toBeDisabled();

    await connectIsell(page);
    popup = await openForm();
    const fill = popup.getByTestId("fill-from-isell");
    await expect(fill).toBeDisabled(); // no HAY typed yet
    await popup.getByLabel("Hays Ref").fill(FAKE_ISELL_HAY);
    await expect(fill).toBeEnabled();
    await fill.click();
    await expect(page.getByTestId("fill-from-isell-summary")).toContainText("Filled from iSell", { timeout: 60_000 });

    // Nothing was saved: the form is still open and no booking carries the HAY.
    await expect(popup).toBeVisible();
    expect(await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where hays_ref = $1`, [FAKE_ISELL_HAY])).toEqual(bookingsBefore);
  });
});

test.describe("iSell booking check: iSell is the source of truth for payments", () => {
  const payments = async (page: Page, bookingId: string) => {
    const res = await page.request.get(`/api/v2/balances/bookings/${bookingId}/payments`);
    return dataOf<{ totalPence: number; paidPence: number; stillToPayPence: number; payments: { amountPence: number; fromIsell: boolean; method: string; note: string | null }[] }>(res, 200);
  };

  test("a check with a deposit adds ONE 'From iSell' payment, and 'still to pay' matches iSell's balance", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    expect((await push(page.request, t.token, payload(REF))).status()).toBe(201); // deposit £500 by Cash, balance £1,900, total £2,400
    const after = await payments(page, b.bookingId);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ amountPence: 50000, fromIsell: true, method: "cash" });
    expect(after.payments[0].note).toMatch(/^From iSell check /);
    expect(after.stillToPayPence).toBe(190000);

    await page.goto(holidayUrl(b));
    const card = page.getByTestId("card-booking-payments");
    await expect(card).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-booking-payments-of")).toContainText("£500 paid of £2,400");
    await expect(page.getByTestId("text-booking-payments-status")).toContainText("£1,900 still to pay");
    await expect(card.locator("[data-testid^='badge-from-isell-']")).toHaveCount(1);
    await expect(card).toContainText("From iSell");
  });

  test("an Overview check records the method and date Overview shows; without them it says they were not read", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const t = await createToken(page);

    // Overview shows the method and date: the payment is cash, on that day, with no "not read" note.
    const withFacts = await seedHayBooking(page, w, "HAY-6765190");
    const body = overview("HAY-6765190", { paid: 500, balance: 1900 });
    (body.payments as Record<string, unknown>).deposit_method = "Cash";
    (body.payments as Record<string, unknown>).deposit_date = inDays(-90);
    expect((await push(page.request, t.token, body)).status()).toBe(201);
    const a = await payments(page, withFacts.bookingId);
    expect(a.payments).toHaveLength(1);
    expect(a.payments[0]).toMatchObject({ amountPence: 50000, fromIsell: true, method: "cash" });
    expect(a.payments[0].note).not.toContain("not read");

    // Overview shows neither: card on the check day, and the note says so.
    const without = await seedHayBooking(page, w, "HAY-6765191");
    expect((await push(page.request, t.token, overview("HAY-6765191", { paid: 500, balance: 1900 }))).status()).toBe(201);
    const c = await payments(page, without.bookingId);
    expect(c.payments).toHaveLength(1);
    expect(c.payments[0]).toMatchObject({ amountPence: 50000, fromIsell: true, method: "card" });
    expect(c.payments[0].note).toContain("method and date not read from iSell");
  });

  test("pushing the same figures again (a newer check) adds no second payment", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(20) }))).status()).toBe(201);
    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(5) }))).status()).toBe(200);
    // An exact replay of the older one is refused as stale and adds nothing either.
    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(20) }))).status()).toBe(409);
    expect((await payments(page, b.bookingId)).payments).toHaveLength(1);
  });

  test("staff £X recorded first: iSell tops up only the difference", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const rec = await page.request.post(`/api/v2/balances/${b.bookingId}/payments`, { data: { amountPence: 20000, method: "card", paidAt: inDays(0) } });
    expect(rec.status(), await rec.text()).toBe(201);
    const t = await createToken(page);
    expect((await push(page.request, t.token, payload(REF))).status()).toBe(201); // iSell says £500 paid
    const after = await payments(page, b.bookingId);
    expect(after.paidPence).toBe(50000);
    expect(after.payments.filter((p) => p.fromIsell).map((p) => p.amountPence)).toEqual([30000]);
  });

  test("a lower iSell figure changes no payment and raises a warning with both figures", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    expect((await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(20) }))).status()).toBe(201); // £500 recorded from iSell
    const lower = await push(page.request, t.token, payload(REF, { checkedAt: minutesAgo(5), deposit: 300, balance: 2100 }));
    expect(lower.status(), await lower.text()).toBe(200);
    expect(((await lower.json()) as { flags: string[] }).flags).toContain("paid_less_than_recorded");
    expect((await payments(page, b.bookingId)).paidPence).toBe(50000);

    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell-paid-warning")).toHaveText("iSell shows £300 paid, Travana has £500 recorded", { timeout: 90_000 });
    await expect(page.getByTestId("list-isell-flags")).toContainText("iSell shows £300 paid, Travana has £500 recorded");
  });

  test("staff can edit or delete a payment that came from iSell like any other", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    expect((await push(page.request, t.token, payload(REF))).status()).toBe(201);
    const [p] = (await payments(page, b.bookingId)).payments as unknown as { id: string }[];
    const edit = await page.request.patch(`/api/v2/balances/${b.bookingId}/payments/${p.id}`, { data: { amountPence: 40000 } });
    expect(edit.status(), await edit.text()).toBe(200);
    expect((await payments(page, b.bookingId)).paidPence).toBe(40000);
    const del = await page.request.delete(`/api/v2/balances/${b.bookingId}/payments/${p.id}`);
    expect(del.status(), await del.text()).toBe(200);
    expect((await payments(page, b.bookingId)).paidPence).toBe(0);
  });
});
