/**
 * The iSell booking check (Grok Bot). Real server and database; nothing leaves the machine (the Grok trigger is never sent,
 * and no test here calls the "Send test" endpoint).
 *
 *  - The owner creates an access token on Integrations; it is shown once.
 *  - A check pushed with that token for a booking with a matching HAY ref shows on the booking: figures, status, flags.
 *  - A batch answers per item (created, unmatched, invalid, stale); one bad item never fails the others.
 *  - Another agency's token cannot attach to this agency's booking; a revoked token is 401.
 *  - The MCP connector lists its three tools for a token and refuses a call without one.
 *  - The Grok routine saves without ever returning the secret, and refuses private or non-https addresses.
 *  - Only the owner can manage tokens and the routine.
 */
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { inDays, seedBalanceBooking } from "../helpers/balances";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

const ISELL = "/api/v2/isell";
const REF = "HAY-6765189";
const PUBLIC_URL = "https://93.184.216.34/hooks/grok"; // a public literal address: saving does no lookup or call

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

test.describe("iSell booking check: tokens on the Integrations page", () => {
  test("the owner creates a token, sees it once, and it is listed by prefix only", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("isell-check-section")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("isell-tokens-empty")).toBeVisible();
    await expect(page.getByTestId("isell-mcp-url")).toContainText("/api/v2/isell/mcp");
    await expect(page.getByTestId("isell-setup-steps")).toContainText("Authorization: Bearer <token>");

    await page.getByTestId("input-isell-token-name").fill("Grok Bot");
    await page.getByTestId("button-isell-token-create").click();
    const reveal = page.getByTestId("isell-token-reveal");
    await expect(reveal).toBeVisible();
    await expect(reveal).toContainText("shown once");
    const token = (await page.getByTestId("isell-token-value").innerText()).trim();
    expect(token).toMatch(/^trv_[A-Za-z0-9]+_[A-Za-z0-9_-]{32,}$/);

    await page.getByTestId("isell-token-done").click();
    await expect(reveal).toHaveCount(0);
    const row = page.getByTestId("isell-tokens-list").locator("li").first();
    await expect(row).toContainText("Grok Bot");
    await expect(row).toContainText("never used");
    await expect(page.locator("body")).not.toContainText(token);

    // Gone for good after a reload; the list shows only the short prefix.
    await page.reload();
    await expect(page.getByTestId("isell-tokens-list")).toBeVisible({ timeout: 90_000 });
    await expect(page.locator("body")).not.toContainText(token);

    // The token works against the machine API.
    const res = await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(token) });
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toEqual({ checks: [] });
  });

  test("revoking asks to confirm, then the token is refused with 401", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const t = await createToken(page);
    expect((await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(t.token) })).status()).toBe(200);

    await page.goto("/agency/integrations");
    await expect(page.getByTestId(`isell-token-row-${t.id}`)).toBeVisible({ timeout: 90_000 });
    await page.getByTestId(`button-isell-token-revoke-${t.id}`).click();
    await page.getByTestId("button-isell-token-revoke-confirm").click();
    await expect(page.getByTestId(`isell-token-revoked-${t.id}`)).toBeVisible();

    const after = await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(t.token) });
    expect(after.status()).toBe(401);
    expect(await after.json()).toEqual({ success: false, message: "Unauthorized" });
    expect((await push(page.request, t.token, payload(REF))).status()).toBe(401);
  });

  test("until Grok Bot signs in, the step-by-step guide is open and offers Travana's Grok Bot; after, it folds away", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");

    const guide = page.getByTestId("isell-own-grok-guide");
    await expect(guide).toBeVisible({ timeout: 90_000 });
    // The easier choice is offered first: a prefilled email to Travana support that asks for no password.
    const request = page.getByTestId("button-isell-request-platform");
    await expect(request).toContainText("Request Travana's Grok Bot");
    const href = (await request.getAttribute("href")) ?? "";
    expect(href).toMatch(/^mailto:support@travana\.com\?subject=/);
    expect(decodeURIComponent(href)).toContain("We have NOT put the password in this email");
    // Seven numbered steps, the connector address and the prompt to paste.
    await expect(page.getByTestId("isell-guide-steps").locator(":scope > li")).toHaveCount(7);
    await expect(page.getByTestId("isell-guide-mcp-url")).toContainText("/api/v2/isell/mcp");
    await expect(page.getByTestId("isell-guide-prompt")).toContainText("list_pending_checks");
    await expect(page.getByTestId("isell-guide-prompt")).toContainText("submit_booking_checks_batch");

    // A token that has never been used keeps the guide open.
    const t = await createToken(page);
    await page.reload();
    await expect(guide).toBeVisible({ timeout: 90_000 });

    // Once Grok Bot has used it, the guide folds to a "connected" line and can be reopened.
    expect((await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(t.token) })).status()).toBe(200);
    await page.reload();
    await expect(page.getByTestId("isell-guide-collapsed")).toContainText("Grok Bot is connected", { timeout: 90_000 });
    await expect(guide).toHaveCount(0);
    await page.getByTestId("button-isell-guide-open").click();
    await expect(guide).toBeVisible();
  });

  test("only the owner manages tokens and the routine: an agent and a manager get 403", async ({ page }) => {
    const w = await workWorld(page);
    for (const who of [w.agent, w.manager1]) {
      await signIn(page, who.email);
      expect((await page.request.get("/api/v2/integration-tokens")).status()).toBe(403);
      expect((await page.request.post("/api/v2/integration-tokens", { data: { name: "x" } })).status()).toBe(403);
      expect((await page.request.get("/api/v2/grok-routine")).status()).toBe(403);
      expect((await page.request.put("/api/v2/grok-routine", { data: { webhook_url: PUBLIC_URL, enabled: false } })).status()).toBe(403);
      expect((await page.request.post("/api/v2/grok-routine/test")).status()).toBe(403);
    }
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

test.describe("iSell booking check: the Grok routine", () => {
  test("saves without ever returning the secret, and keeps it when it is left blank", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const secret = "e2e-routine-secret-0123456789";

    const saved = await page.request.put("/api/v2/grok-routine", { data: { webhook_url: PUBLIC_URL, secret, enabled: true } });
    const view = await dataOf<{ hasUrl: boolean; urlPreview: string; enabled: boolean; hasSecret: boolean }>(saved, 200);
    expect(view).toMatchObject({ hasUrl: true, urlPreview: `https://93.184.216.34/…${PUBLIC_URL.slice(-4)}`, enabled: true, hasSecret: true });
    // The address is write-only like the secret: only a masked preview is ever returned.
    expect(await saved.text()).not.toContain("hooks/grok");
    expect(await saved.text()).not.toContain(secret);

    // Leaving the secret out keeps the stored one (and the reply still never carries it).
    const again = await page.request.put("/api/v2/grok-routine", { data: { webhook_url: PUBLIC_URL, enabled: false } });
    expect(await dataOf<{ hasSecret: boolean; enabled: boolean }>(again, 200)).toMatchObject({ hasSecret: true, enabled: false });
    const read = await page.request.get("/api/v2/grok-routine");
    expect(await read.text()).not.toContain(secret);
    expect(await dataOf<{ pendingRequests: number; noReplyRequests: number }>(read, 200)).toMatchObject({ pendingRequests: 0, noReplyRequests: 0 });

    // The form shows "saved" without the value.
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("input-isell-webhook-url")).toHaveValue("", { timeout: 90_000 });
    await expect(page.getByTestId("input-isell-webhook-url")).toHaveAttribute("placeholder", /Saved: https:\/\/93\.184\.216\.34\/…/);
    await expect(page.locator("body")).not.toContainText("hooks/grok");
    await expect(page.getByTestId("input-isell-webhook-secret")).toHaveValue("");
    await expect(page.getByTestId("input-isell-webhook-secret")).toHaveAttribute("placeholder", /Saved/);
    await expect(page.locator("body")).not.toContainText(secret);
  });

  test("a private, loopback or non-https URL is refused and nothing is saved", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    for (const url of ["https://127.0.0.1/hook", "https://10.0.0.5/hook", "https://169.254.169.254/latest", "https://localhost/hook", "http://93.184.216.34/hook", "https://93.184.216.34:8443/hook"]) {
      const res = await page.request.put("/api/v2/grok-routine", { data: { webhook_url: url, secret: "e2e-routine-secret-0123456789", enabled: false } });
      expect(res.status(), `${url}: ${await res.text()}`).toBe(400);
    }
    const read = await dataOf<{ hasUrl: boolean; hasSecret: boolean }>(await page.request.get("/api/v2/grok-routine"), 200);
    expect(read).toMatchObject({ hasUrl: false, hasSecret: false });
  });

  test("it will not switch on without a URL and a secret", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    expect((await page.request.put("/api/v2/grok-routine", { data: { webhook_url: null, enabled: true } })).status()).toBe(400);
    expect((await page.request.put("/api/v2/grok-routine", { data: { webhook_url: PUBLIC_URL, enabled: true } })).status()).toBe(400);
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

  test("pressing Check iSell now adds a manual request that Grok can pull; the button then says 'Requested ... ago' and a second press is refused", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    const t = await createToken(page); // Grok is set up; the routine stays off, so nothing is sent

    await openCostings(page, b);
    const button = page.getByTestId("button-check-isell-now");
    await expect(button).toHaveText("Check iSell now");
    await expect(button).toBeEnabled();
    await button.click();
    await expect(button).toHaveText(/Requested \d+ min ago/, { timeout: 30_000 });
    await expect(button).toBeDisabled();
    await expect(page.getByTestId("costings-isell-checked")).toContainText("Check requested");

    const pending = await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(t.token) });
    const body = (await pending.json()) as { checks: { hays_ref: string; reason: string; target_date: string }[] };
    expect(body.checks).toEqual([{ hays_ref: REF, reason: "manual", target_date: inDays(0) }]);

    // A second press (here through the API) inside 10 minutes is refused with the wait.
    const again = await page.request.post(requestUrl(b.bookingId));
    expect(again.status()).toBe(409);
    const refusal = (await again.json()) as { code: string; retryAfter: number };
    expect(refusal.code).toBe("ISELL_RECENTLY_REQUESTED");
    expect(refusal.retryAfter).toBeGreaterThan(0);
    expect(refusal.retryAfter).toBeLessThanOrEqual(600);

    // The next check fulfils it: it is no longer pending.
    expect((await push(page.request, t.token, payload(REF))).status()).toBe(201);
    const after = await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(t.token) });
    expect(((await after.json()) as { checks: unknown[] }).checks).toEqual([]);
  });

  test("the API answers 201 {requestedAt, dispatched:false, dispatchStatus:'not_configured'} when the routine is off, for any staff who can read the booking", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await createToken(page);
    await signIn(page, w.agent.email);
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status(), await res.text()).toBe(201);
    const data = ((await res.json()) as { data: { requestedAt: string; dispatched: boolean; dispatchStatus: string } }).data;
    expect(data).toMatchObject({ dispatched: false, dispatchStatus: "not_configured" });
    expect(Number.isNaN(Date.parse(data.requestedAt))).toBe(false);
  });

  test("without Grok set up the button is disabled with the Integrations hint, and the API says ISELL_NOT_SET_UP", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    await signIn(page, w.admin.email);
    await openCostings(page, b);
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled();
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", "Set up the Grok booking check on the Integrations page");
    const res = await page.request.post(requestUrl(b.bookingId));
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_NOT_SET_UP" });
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
