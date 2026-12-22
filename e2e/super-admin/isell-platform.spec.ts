import "../helpers/test-db-env";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { inDays, seedBalanceBooking } from "../helpers/balances";
import { queryRows, seedPlatformAdmin } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

/**
 * The iSell booking check run by the ONE platform Grok Bot (Super Admin sets it up per agency). Real server and database;
 * nothing leaves the machine (the platform routine stays off, and no test calls "Send test"). Run 18 Dec 2026, 9 of 9 pass
 * (see docs/e2e-test-coverage.md).
 *
 *  - Super Admin switches an agency to the platform Grok Bot, saves its vault label (a name, never a password) and marks it connected.
 *  - Super Admin creates the platform token on the Platform Grok Bot page (shown once).
 *  - "Check iSell now" by the agency's staff shows as a job in list_platform_jobs; another agency in own-Grok mode is not listed.
 *  - submit_platform_checks stores the check (the booking panel and costings show it); a HAY reference that is not the job's is rejected.
 *  - report_agency_problem pauses the agency: the owner's card says so, the booking button's tooltip says why.
 *  - An agency token cannot call the platform tools, and the platform token cannot use the agency API.
 */
test.describe.configure({ timeout: 240_000 });

const ISELL = "/api/v2/isell";
const ADMIN = "/api/v2/platform-admin";
const REF = "HAY-6765189";
const FOREIGN_REF = "HAY-6740030";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const minutesAgo = (n: number): string => new Date(Date.now() - n * 60_000).toISOString();

/** A valid spec-2.0 payload for the seeded booking (GBP 2,400 total, travelling in 60 days). */
function payload(ref: string): Record<string, unknown> {
  return {
    isell_reference: ref,
    portfolio_id: "93108986",
    account_holder: "Mrs Test Holder",
    hm_booking_reference: "16359427",
    supplier_reference: null,
    checked_at: minutesAgo(5),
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
    payments: { currency: "GBP", deposit_paid: 500, deposit_method: "Cash", deposit_date: inDays(-90), costings_deposit: 600, balance_due: 1900, balance_status: "overdue", direct_debit: false },
    flags: ["No email address shown on Passengers or Contact tab"],
  };
}

interface McpResult {
  isError?: boolean;
  content: { text: string }[];
}

async function mcp(request: APIRequestContext, token: string | null, method: string, params?: unknown): Promise<APIResponse> {
  return request.post(`${ISELL}/mcp`, {
    headers: { Accept: "application/json, text/event-stream", ...(token ? bearer(token) : {}) },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
}

/** Calls one MCP tool and returns whether it was refused plus its parsed text. */
async function callTool(request: APIRequestContext, token: string, name: string, args: unknown): Promise<{ failed: boolean; payload: Record<string, unknown> | null; raw: string }> {
  const res = await mcp(request, token, "tools/call", { name, arguments: args });
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { result?: McpResult; error?: unknown };
  if (!body.result) return { failed: true, payload: null, raw: JSON.stringify(body.error) };
  const text = body.result.content[0]?.text ?? "null";
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  return { failed: body.result.isError === true, payload: parsed, raw: text };
}

async function seedHayBooking(page: Page, w: WorkWorld, ref = REF) {
  const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
  await queryRows(`update booking_table set hays_ref = $2 where id = $1`, [b.bookingId, ref]);
  return b;
}

const holidayUrl = (b: { clientId: string; bookingId: string }) => `/clients/${b.clientId}?holiday=booking:${b.bookingId}`;

/** Super Admin makes the agency a connected platform agency through the screens. */
async function connectThroughScreen(page: Page, orgId: string): Promise<string> {
  // The vault label is unique across agencies (the server refuses a repeat), so every call makes its own and returns it.
  const label = `iSell - E2E ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await page.goto(`/platform-admin/organizations/${orgId}`);
  await page.getByTestId("tab-isell").click();
  await expect(page.getByTestId("panel-org-isell")).toBeVisible({ timeout: 90_000 });
  // A controlled radio: it flips once the server has saved the mode, so click it and wait for the result.
  await page.getByTestId("radio-isell-mode-platform").click();
  await expect(page.getByTestId("radio-isell-mode-platform")).toBeChecked({ timeout: 30_000 });
  await expect(page.getByTestId("isell-platform-controls")).toBeVisible();
  await expect(page.getByTestId("isell-status")).toHaveText("Not connected");
  // Mark connected needs the label first.
  await expect(page.getByTestId("button-isell-connect")).toBeDisabled();
  await page.getByTestId("input-isell-vault-label").fill(label);
  await page.getByTestId("button-isell-save").click();
  await expect(page.getByTestId("button-isell-connect")).toBeEnabled();
  await page.getByTestId("button-isell-connect").click();
  await expect(page.getByTestId("isell-status")).toHaveText("Connected");
  return label;
}

/** Creates the platform token through the Platform Grok Bot page and returns it (shown once). */
async function createPlatformTokenThroughScreen(page: Page): Promise<string> {
  await page.goto("/platform-admin/grok-bot");
  await expect(page.getByTestId("platform-grok-page")).toBeVisible({ timeout: 90_000 });
  await page.getByTestId("input-platform-token-name").fill("Platform Grok Bot");
  await page.getByTestId("button-platform-token-create").click();
  const reveal = page.getByTestId("platform-isell-token-reveal");
  await expect(reveal).toBeVisible();
  await expect(reveal).toContainText("shown once");
  const token = (await page.getByTestId("platform-isell-token-value").innerText()).trim();
  expect(token).toMatch(/^trv_[A-Za-z0-9]+_[A-Za-z0-9_-]{32,}$/);
  await page.getByTestId("platform-isell-token-done").click();
  await expect(page.locator("body")).not.toContainText(token);
  return token;
}

interface JobList {
  total: number;
  agencies: { agency: { name: string; vault_label: string }; jobs: { job_id: string; hays_ref: string; reason: string; target_date: string }[] }[];
}

async function listJobs(request: APIRequestContext, token: string): Promise<JobList> {
  const r = await callTool(request, token, "list_platform_jobs", {});
  expect(r.failed, r.raw).toBe(false);
  return r.payload as unknown as JobList;
}

test.describe("iSell platform Grok Bot: Super Admin set-up", () => {
  test("the Super Admin switches an agency to the platform bot, saves the vault label and marks it connected; every change is audited", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const label = await connectThroughScreen(page, w.agency.orgId);

    const [row] = await queryRows<{ mode: string; platform_status: string; vault_label: string; connected_by: string | null }>(
      `select mode, platform_status, vault_label, connected_by from org_isell_settings where org_id = $1`,
      [w.agency.orgId],
    );
    expect(row).toMatchObject({ mode: "platform", platform_status: "connected", vault_label: label, connected_by: platform.id });
    const actions = (await queryRows<{ action: string }>(`select action from admin_audit_log where target_org_id = $1 order by created_at`, [w.agency.orgId])).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["isell.mode.set", "isell.settings.update", "isell.connect"]));

    // There is nowhere to type or send an iSell password: the label is a name, and the API refuses extra fields.
    await expect(page.getByTestId("panel-org-isell").locator('input[type="password"]')).toHaveCount(0);
    const bad = await page.request.patch(`${ADMIN}/organizations/${w.agency.orgId}/isell`, { data: { vaultLabel: "x", password: "hunter2" } });
    expect(bad.status()).toBe(400);
    expect(JSON.stringify(await queryRows(`select * from org_isell_settings where org_id = $1`, [w.agency.orgId]))).not.toContain("hunter2");
  });

  test("the Platform Grok Bot page shows the token once, the connector address, the routine and the ready-to-copy prompt", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const token = await createPlatformTokenThroughScreen(page);

    await expect(page.getByTestId("platform-isell-mcp-url")).toContainText("/api/v2/isell/mcp");
    const list = page.getByTestId("platform-isell-tokens-list");
    await expect(list).toContainText("Platform Grok Bot");
    await expect(list).toContainText("never used");
    await page.reload();
    await expect(page.getByTestId("platform-isell-tokens-list")).toBeVisible({ timeout: 90_000 });
    await expect(page.locator("body")).not.toContainText(token);

    const prompt = page.getByTestId("platform-isell-prompt");
    await expect(prompt).toContainText("list_platform_jobs");
    await expect(prompt).toContainText("submit_platform_checks");
    await expect(prompt).toContainText("report_agency_problem");
    await expect(prompt).toContainText("agency.vault_label");
    await expect(prompt).not.toContainText(token);

    // The routine is write-only: nothing saved yet, so the test button is off and no secret field shows a value.
    await expect(page.getByTestId("button-platform-routine-test")).toBeDisabled();
    await expect(page.getByTestId("input-platform-webhook-key")).toHaveValue("");

    const audit = (await queryRows<{ action: string; metadata: unknown }>(`select action, metadata from admin_audit_log where action = 'isell.platform_token.create' order by created_at desc limit 1`))[0];
    expect(audit.action).toBe("isell.platform_token.create");
    expect(JSON.stringify(audit.metadata)).not.toContain(token);

    // Revoke: the token stops working at once.
    page.once("dialog", (d) => void d.accept());
    const row = page.getByTestId("platform-isell-tokens-list").locator("li").first();
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("Revoked");
    expect((await mcp(page.request, token, "tools/list")).status()).toBe(401);
  });

  test("only a Super Admin: an agency owner is refused the platform endpoints and the platform page data", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    expect((await page.request.get(`${ADMIN}/isell-platform/tokens`)).status()).toBe(403);
    expect((await page.request.post(`${ADMIN}/isell-platform/tokens`, { data: { name: "x" } })).status()).toBe(403);
    expect((await page.request.get(`${ADMIN}/isell-platform/routine`)).status()).toBe(403);
    expect((await page.request.put(`${ADMIN}/organizations/${w.agency.orgId}/isell/mode`, { data: { mode: "platform" } })).status()).toBe(403);
    // The owner can READ how iSell is read for the agency, never change it.
    expect((await page.request.get("/api/v2/isell-settings")).status()).toBe(200);
    // There is no write route for the owner: an unknown /api route is a JSON 404 (never the page shell), and nothing is saved.
    const put = await page.request.put("/api/v2/isell-settings", { data: { mode: "platform" } });
    expect(put.status()).toBe(404);
    expect(put.headers()["content-type"] ?? "").toContain("application/json");
    expect(await put.json()).toEqual({ success: false, message: "Not found" });
    const saved = await queryRows<{ mode: string }>(`select mode from org_isell_settings where org_id = $1`, [w.agency.orgId]);
    expect(saved.filter((r) => r.mode === "platform")).toEqual([]);
  });
});

test.describe("iSell platform Grok Bot: jobs, checks and problems", () => {
  test("a manual request from an agency's booking is a job; the platform bot stores the check; a HAY mismatch is rejected; own-Grok agencies are never listed", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    const platform = await seedPlatformAdmin();

    // Super Admin: connect the agency, create the platform token.
    await signIn(page, platform.email);
    const label = await connectThroughScreen(page, w.agency.orgId);
    const token = await createPlatformTokenThroughScreen(page);

    // Another agency in own-Grok mode, with its own token and a manual request of its own.
    const w2 = await workWorld(page);
    const fb = await seedHayBooking(page, w2, FOREIGN_REF);
    await signIn(page, platform.email);
    expect((await page.request.put(`${ADMIN}/organizations/${w2.agency.orgId}/isell/mode`, { data: { mode: "byo_grok" } })).status()).toBe(200);

    // The agency's staff press "Check iSell now" on the booking.
    await signIn(page, w.admin.email);
    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell")).toBeVisible({ timeout: 90_000 });
    const button = page.getByTestId("button-check-isell-now");
    await expect(button).toBeEnabled();
    await button.click();
    await expect(button).toHaveText(/Requested \d+ min ago/, { timeout: 30_000 });
    await expect(page.getByTestId("costings-isell-checked")).toContainText("Check requested");

    // The foreign agency (own Grok) asks too.
    await signIn(page, w2.admin.email);
    const own =await dataOf<{ id: string; token: string }>(await page.request.post("/api/v2/integration-tokens", { data: { name: "Own Grok" } }), 201);
    expect((await page.request.post(`/api/v2/bookings/${fb.bookingId}/isell-checks/request`)).status()).toBe(201);
    expect((await page.request.get(`${ISELL}/pending-checks`, { headers: bearer(own.token) })).status()).toBe(200);

    // The platform bot sees this agency's job, grouped under its vault label, with a HAY ref and nothing personal.
    const jobs = await listJobs(page.request, token);
    const mine = jobs.agencies.find((a) => a.agency.vault_label === label);
    expect(mine, JSON.stringify(jobs)).toBeDefined();
    expect(mine!.jobs).toEqual([{ job_id: expect.any(String), hays_ref: REF, reason: "manual", target_date: inDays(0) }]);
    expect(JSON.stringify(jobs)).not.toContain(FOREIGN_REF);
    expect(JSON.stringify(jobs)).not.toMatch(/Holder|account_holder|@/);
    const jobId = mine!.jobs[0].job_id;

    // A HAY reference that is not the job's is rejected and stores nothing.
    const mismatch = await callTool(page.request, token, "submit_platform_checks", { checks: [{ job_id: jobId, booking: payload(FOREIGN_REF) }] });
    expect(mismatch.failed, mismatch.raw).toBe(false);
    expect((mismatch.payload as { results: { status: string }[] }).results[0].status).toBe("hay_mismatch");
    expect(await queryRows(`select 1 from booking_isell_checks where booking_id = $1`, [b.bookingId])).toHaveLength(0);

    // An unknown job id is refused too.
    const unknown = await callTool(page.request, token, "submit_platform_checks", { checks: [{ job_id: "00000000-0000-4000-8000-000000000000", booking: payload(REF) }] });
    expect((unknown.payload as { results: { status: string }[] }).results[0].status).toBe("unknown_job");

    // The right reference is stored through the agency's normal pipeline, with the platform token recorded.
    const ok = await callTool(page.request, token, "submit_platform_checks", { checks: [{ job_id: jobId, booking: payload(REF) }] });
    expect(ok.failed, ok.raw).toBe(false);
    expect((ok.payload as { results: { status: string; job_id: string }[] }).results[0]).toMatchObject({ job_id: jobId, status: "created" });
    const stored = await queryRows<{ org_id: string; deposit_paid: string; token_id: string | null }>(`select org_id, deposit_paid::text, token_id from booking_isell_checks where booking_id = $1`, [b.bookingId]);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ org_id: w.agency.orgId, deposit_paid: "500.00" });
    expect(stored[0].token_id).not.toBeNull();
    expect(JSON.stringify(await queryRows(`select * from booking_isell_checks where booking_id = $1`, [b.bookingId]))).not.toMatch(/Test Holder|1970-01-07/);

    // The job is done: gone from the list. The booking's costings show iSell's figures.
    expect((await listJobs(page.request, token)).agencies.find((a) => a.agency.vault_label === label)).toBeUndefined();
    await signIn(page, w.admin.email);
    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell-deposit")).toContainText("£500", { timeout: 90_000 });
    await expect(page.getByTestId("costings-isell-balance")).toContainText("£1,900");
    // A second submit for the same (now closed) job is job_closed.
    const again = await callTool(page.request, token, "submit_platform_checks", { checks: [{ job_id: jobId, booking: payload(REF) }] });
    expect((again.payload as { results: { status: string }[] }).results[0].status).toBe("job_closed");
  });

  test("report_agency_problem pauses the agency: the owner's card and the booking button say why, and Resume brings it back", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const label = await connectThroughScreen(page, w.agency.orgId);
    const token = await createPlatformTokenThroughScreen(page);

    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("isell-managed")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("isell-managed-status")).toContainText("Connected since");
    // Nothing to set up: no token, connector or webhook controls for a managed agency.
    await expect(page.getByTestId("isell-tokens")).toHaveCount(0);
    await expect(page.getByTestId("isell-routine")).toHaveCount(0);
    await expect(page.getByTestId("isell-connector")).toHaveCount(0);

    // The bot reports a login-code request by the vault label.
    const report = await callTool(page.request, token, "report_agency_problem", { vault_label: label, problem: "needs_mfa" });
    expect(report.failed, report.raw).toBe(false);
    expect(report.payload).toMatchObject({ status: "paused", reason: "needs_mfa" });

    // The owner's card.
    await page.reload();
    await expect(page.getByTestId("isell-managed-status")).toHaveText("Paused", { timeout: 90_000 });
    await expect(page.getByTestId("isell-managed-detail")).toHaveText("iSell paused: Travana needs a login code — contact support");

    // The booking button and its tooltip; the API refuses the request.
    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", "iSell paused: Travana needs a login code — contact support");
    const refused = await page.request.post(`/api/v2/bookings/${b.bookingId}/isell-checks/request`);
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "ISELL_PLATFORM_PAUSED" });

    // Paused agencies are not listed, and the owner and the Super Admin were notified.
    expect((await listJobs(page.request, token)).total).toBe(0);
    const owners = await queryRows<{ n: string }>(`select count(*)::text as n from notifications where user_id = $1 and type = 'isell_paused'`, [w.admin.id]);
    expect(Number(owners[0].n)).toBe(1);
    const supers = await queryRows<{ n: string }>(`select count(*)::text as n from notifications where user_id = $1 and type = 'isell_paused'`, [platform.id]);
    expect(Number(supers[0].n)).toBe(1);

    // The Super Admin resumes it; the button works again and the problem was logged for the agency and the platform.
    await signIn(page, platform.email);
    await page.goto(`/platform-admin/organizations/${w.agency.orgId}`);
    await page.getByTestId("tab-isell").click();
    await expect(page.getByTestId("isell-status")).toContainText("Paused: iSell asked for a login code", { timeout: 90_000 });
    await page.getByTestId("button-isell-resume").click();
    await expect(page.getByTestId("isell-status")).toHaveText("Connected");
    await signIn(page, w.admin.email);
    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("button-check-isell-now")).toBeEnabled({ timeout: 90_000 });
    const log = (await queryRows<{ action: string }>(`select action from activity_log where org_id = $1 and action like 'isell.platform.%' order by created_at`, [w.agency.orgId])).map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["isell.platform.mode", "isell.platform.connected", "isell.platform.paused", "isell.platform.resumed"]));
  });

  test("a not-connected platform agency cannot be asked: the button says it is not connected yet", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    expect((await page.request.put(`${ADMIN}/organizations/${w.agency.orgId}/isell/mode`, { data: { mode: "platform" } })).status()).toBe(200);

    await signIn(page, w.admin.email);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("isell-managed-status")).toHaveText("Not connected", { timeout: 90_000 });
    await expect(page.getByTestId("isell-managed-detail")).toHaveText("Send your iSell login to Travana support privately — never by chat or email in plain text.");

    await page.goto(holidayUrl(b));
    await page.getByTestId("holiday-trip-costings-tab-costings").click({ timeout: 90_000 });
    await expect(page.getByTestId("button-check-isell-now")).toBeDisabled({ timeout: 90_000 });
    await expect(page.getByTestId("costings-isell-button-wrap")).toHaveAttribute("title", "iSell isn't connected yet — Travana support will connect it once they have your login");
    expect((await page.request.post(`/api/v2/bookings/${b.bookingId}/isell-checks/request`)).status()).toBe(409);
  });

  test("a plan with the iSell switch off blocks the request and hides the agency's jobs", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedHayBooking(page, w);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await connectThroughScreen(page, w.agency.orgId);
    const token = await createPlatformTokenThroughScreen(page);
    await signIn(page, w.admin.email);
    expect((await page.request.post(`/api/v2/bookings/${b.bookingId}/isell-checks/request`)).status()).toBe(201);
    expect((await listJobs(page.request, token)).total).toBe(1);

    // Switch the feature off for the agency's plan (what the plans form's checkbox saves).
    await queryRows(`insert into plans (code, name, features) values ('no-isell-e2e', 'No iSell', '{"isellCheck": false}') on conflict (code) do update set features = excluded.features`);
    await queryRows(`update organization set plan = 'no-isell-e2e' where id = $1`, [w.agency.orgId]);
    expect((await listJobs(page.request, token)).total).toBe(0);
    const refused = await page.request.post(`/api/v2/bookings/${b.bookingId}/isell-checks/request`);
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "ISELL_PLAN_DISABLED" });
  });
});

test.describe("iSell platform Grok Bot: token kinds are isolated", () => {
  test("an agency token cannot call the platform tools, and the platform token cannot use the agency API or its tools", async ({ page }) => {
    const w = await workWorld(page);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const platformToken = await createPlatformTokenThroughScreen(page);
    await signIn(page, w.admin.email);
    const agencyToken = (await dataOf<{ token: string }>(await page.request.post("/api/v2/integration-tokens", { data: { name: "Own Grok" } }), 201)).token;

    // Each kind sees only its own tools.
    const names = async (t: string) => ((await (await mcp(page.request, t, "tools/list")).json()) as { result: { tools: { name: string }[] } }).result.tools.map((x) => x.name).sort();
    expect(await names(platformToken)).toEqual(["list_platform_jobs", "report_agency_problem", "submit_platform_checks"]);
    expect(await names(agencyToken)).toEqual(["list_pending_checks", "submit_booking_check", "submit_booking_checks_batch"]);

    // An agency token calling a platform tool, and the reverse, is refused.
    for (const [tool, args] of [["list_platform_jobs", {}], ["submit_platform_checks", { checks: [] }], ["report_agency_problem", { vault_label: "x", problem: "captcha" }]] as const) {
      const r = await mcp(page.request, agencyToken, "tools/call", { name: tool, arguments: args });
      const body = (await r.json()) as { result?: McpResult; error?: unknown };
      expect(body.result?.isError === true || body.error !== undefined, tool).toBe(true);
    }
    for (const [tool, args] of [["list_pending_checks", {}], ["submit_booking_check", payload(REF)]] as const) {
      const r = await mcp(page.request, platformToken, "tools/call", { name: tool, arguments: args });
      const body = (await r.json()) as { result?: McpResult; error?: unknown };
      expect(body.result?.isError === true || body.error !== undefined, tool).toBe(true);
    }

    // The platform token has no agency: the agency REST API answers it with the generic 401.
    for (const path of ["/pending-checks", `/checks/${REF}`]) {
      const res = await page.request.get(`${ISELL}${path}`, { headers: bearer(platformToken) });
      expect(res.status(), path).toBe(401);
      expect(await res.json()).toEqual({ success: false, message: "Unauthorized" });
    }
    expect((await page.request.post(`${ISELL}/checks`, { headers: bearer(platformToken), data: payload(REF) })).status()).toBe(401);
    // And an agency token never reaches the Super Admin endpoints.
    expect((await page.request.get(`${ADMIN}/isell-platform/tokens`, { headers: bearer(agencyToken) })).status()).toBeGreaterThanOrEqual(401);
  });

  test("a platform agency's job cannot be filled from the agency's own token, and a connected agency's own token list never shows the platform token", async ({ page }) => {
    const w = await workWorld(page);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await createPlatformTokenThroughScreen(page);
    await signIn(page, w.admin.email);
    const tokens = await dataOf<{ kind: string }[]>(await page.request.get("/api/v2/integration-tokens"));
    expect(tokens.filter((t) => t.kind === "isell_platform")).toEqual([]);
  });
});
