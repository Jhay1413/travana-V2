import type { Page } from "@playwright/test";
import { apiCreateClient, apiCreateQuoteDeal, dataOf, dbBookingFor, signIn, type ClientRow } from "../helpers/deals";
import { expect, expectLoginOk, expectToast, test } from "../helpers/fixtures";
import { fakeProviders } from "../helpers/fake-providers";
import { connectFakeWhatsapp, disconnectAll, logRows, optOut, saveAutoTemplate, setStoredChannel, switchOn } from "../helpers/messaging";
import { apiTemplate } from "../helpers/messages";
import { seedPortalCustomer } from "../helpers/portal";
import { queryRows, seedDealsAgency, seedHomeworker, seedMember, type DealsAgency } from "../helpers/seed";

/**
 * Automatic customer messages: the agency chooses WhatsApp (the default) or SMS, and what cannot be delivered on that
 * channel is not sent at all. The screen for this moved from the Integrations page to the Messages page (Automatic messages tab); the
 * sending rules below are unchanged and are still checked against the same fakes. Both providers are the loopback fakes (helpers/fake-providers.ts): nothing leaves this
 * machine, and every call they receive is recorded so a spec can say "exactly one template send, zero SMS".
 */

const PHONE = "07700900123";
const PHONE_DIGITS = "447700900123";
const SETTINGS = "/api/v2/customer-messaging/settings";
const READINESS = "/api/v2/customer-messaging/readiness";
const TEMPLATE = (purpose: string) => `/api/v2/customer-messaging/templates/${purpose}`;

test.beforeEach(async () => {
  await fakeProviders.reset();
});
test.afterAll(async () => {
  await disconnectAll();
});

/** The messages are sent in the background after the booking: give a stray one time to show up before saying there is none. */
const settle = (page: Page) => page.waitForTimeout(1_500);

/** An agency with a WhatsApp workspace, the booking-confirmation message switched on and a template chosen for it. */
async function readyAgency(): Promise<DealsAgency> {
  const agency = await seedDealsAgency();
  await connectFakeWhatsapp(agency.orgId);
  await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
  await saveAutoTemplate(agency.orgId, "booking_confirmation", {
    templateName: "booking_confirmed",
    variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } },
  });
  return agency;
}

/** Books a deal for a new client of this agency (the same conversion the pipeline's Booked column does). */
async function book(page: Page, agency: DealsAgency, phone = PHONE): Promise<ClientRow> {
  const userId = await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request, { phoneNumber: phone });
  const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
  const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: "HAY-1234567", supplierRef: "TUI 1" } });
  expect(res.status(), await res.text()).toBe(201);
  expect(await dbBookingFor(deal.transactionId)).toBeTruthy();
  return client;
}

/** Waits for the background send to finish (it always leaves one log row), then returns the rows. */
async function waitForLog(clientId: string, count = 1) {
  await expect.poll(async () => (await logRows(clientId)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(count);
  // A send is reserved as "pending" first and settled once the provider answers: wait for that, so a check never
  // races the settle (the usage recording that now starts beside the send can delay it by a moment).
  await expect
    .poll(async () => (await logRows(clientId)).filter((r) => r.status === "pending").length, { timeout: 20_000 })
    .toBe(0);
  return logRows(clientId);
}

/** The Automatic messages tab of the Messages page (the old Integrations section moved here). */
async function openAutomatic(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.goto("/agency/messages?tab=automatic");
  // The first visit compiles the page in the dev server, which can take a while.
  await expect(page.getByTestId("automatic-tab")).toBeVisible({ timeout: 90_000 });
}

const noteOf = (page: Page, purpose: string) => page.getByTestId(`auto-note-${purpose}`);
const switchOf = (page: Page, purpose: string) => page.getByTestId(`auto-switch-${purpose}`).getByRole("switch");

test.describe("Automatic messages on the Messages page", () => {
  test("a manager sees the table, switches the channel, picks a template and the row turns to On", { tag: "@smoke" }, async ({ page, request }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await openAutomatic(page, agency.adminEmail);

    // WhatsApp is the default, and no template has been chosen yet: switched on, but not being sent, in plain words.
    await expect(page.getByTestId("auto-channel-segmented").getByRole("button", { name: "WhatsApp" })).toHaveAttribute("aria-pressed", "true");
    await expect(noteOf(page, "booking_confirmation")).toHaveText("Pick an approved template");
    await expect(noteOf(page, "booking_confirmation")).toHaveAttribute("data-tone", "red");
    // A type nobody switched on is grey, not red; the sign-in link is always on.
    await expect(noteOf(page, "portal_ready")).toHaveAttribute("data-tone", "grey");
    await expect(page.getByTestId("auto-always-on-portal_sign_in")).toHaveText("Always on");

    // The old fake template was not written in Travana, so say what its two numbers stand for first (Templates tab), then choose it.
    await expectLoginOk(request, agency.adminEmail);
    const legacy = (await apiTemplate(request, "booking_confirmed"))!;
    expect(legacy.details).toBeNull();
    await page.getByRole("tab", { name: /^WhatsApp templates/ }).click();
    await page.getByTestId(`template-row-${legacy.key}`).click();
    await page.getByTestId("template-detail-chips").getByRole("button", { name: "+ First name" }).click();
    await page.getByTestId("template-detail-chips").getByRole("button", { name: "+ Destination" }).click();
    await page.getByTestId("template-save-details").click();
    await expect(page.getByTestId("templates-notice")).toContainText("Nothing was sent to Meta");

    await page.getByRole("tab", { name: /^Automatic messages/ }).click();
    await page.getByTestId("button-edit-booking_confirmation").click();
    await page.getByTestId(`auto-template-chip-booking_confirmed::en_GB`).getByRole("button").click();
    await page.getByTestId("button-save-auto").click();
    await expect(page.getByTestId("auto-saved")).toBeVisible();
    await page.getByTestId("button-auto-close").click();
    await expect(noteOf(page, "booking_confirmation")).toHaveText("On");
    await expect(noteOf(page, "booking_confirmation")).toHaveAttribute("data-tone", "green");

    // What was saved is what the server holds, for this agency only.
    const saved = await dataOf<{ templateName: string; variables: Record<string, { source: string }> }>(await page.request.get(TEMPLATE("booking_confirmation")));
    expect(saved).toMatchObject({ templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } });

    // Switch the channel to text messages and back.
    await page.getByTestId("auto-channel-segmented").getByRole("button", { name: "Text message" }).click();
    await page.getByTestId("auto-channel-confirm").getByRole("button", { name: "Change" }).click();
    await expect.poll(async () => (await dataOf<{ autoChannel: string }>(await page.request.get(SETTINGS))).autoChannel).toBe("sms");
    await expect(page.getByTestId("auto-channel-segmented").getByRole("button", { name: "Text message" })).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("auto-channel-segmented").getByRole("button", { name: "WhatsApp" }).click();
    await page.getByTestId("auto-channel-confirm").getByRole("button", { name: "Change" }).click();
    await expect.poll(async () => (await dataOf<{ autoChannel: string }>(await page.request.get(SETTINGS))).autoChannel).toBe("whatsapp");
  });

  test("the on/off switch lives on the row: it turns the type off and on, and a type with no template cannot be switched on", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } });
    await openAutomatic(page, agency.adminEmail);

    await expect(noteOf(page, "booking_confirmation")).toHaveText("On");
    await switchOf(page, "booking_confirmation").click();
    await expect(noteOf(page, "booking_confirmation")).toHaveText("Off");
    expect(await queryRows(`select 1 from sms_templates where org_id = $1 and auto_trigger = 'on_booking_create' and active`, [agency.orgId])).toHaveLength(0);
    await switchOf(page, "booking_confirmation").click();
    await expect(noteOf(page, "booking_confirmation")).toHaveText("On");

    // Portal ready has no template yet: its switch is locked with the reason, and nothing is created.
    await expect(switchOf(page, "portal_ready")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("auto-held-portal_ready")).toContainText("Pick an approved template");
    await switchOf(page, "portal_ready").click({ force: true });
    await expect(noteOf(page, "portal_ready")).toHaveText("Off");
    expect(await queryRows(`select 1 from sms_templates where org_id = $1 and auto_trigger = 'on_pin_set'`, [agency.orgId])).toHaveLength(0);
  });

  test("an agent cannot switch a customer message on through the text templates or the switch endpoint", async ({ request }) => {
    const agency = await seedDealsAgency();
    await expectLoginOk(request, agency.agentEmail);
    const created = await request.post("/api/v2/sms/templates", { data: { name: "x", body: "y", category: "booking_confirmation", autoTrigger: "on_booking_create", active: true } });
    expect(created.status()).toBe(403);
    expect(await queryRows(`select 1 from sms_templates where org_id = $1 and auto_trigger = 'on_booking_create'`, [agency.orgId])).toHaveLength(0);
    expect((await request.put("/api/v2/customer-messaging/switch/booking_confirmation", { data: { active: true } })).status()).toBe(403);
  });

  test("readiness says why a type is not being sent when WhatsApp is not connected", async ({ page }) => {
    const agency = await seedDealsAgency();
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await signIn(page, agency.adminEmail);
    // No workspace for this agency: the Integrations page says so before it shows anything else.
    const readiness = await dataOf<{ autoChannel: string; purposes: { purpose: string; ready: boolean; reason: string | null }[] }>(await page.request.get(READINESS));
    expect(readiness.autoChannel).toBe("whatsapp");
    expect(readiness.purposes.find((p) => p.purpose === "booking_confirmation")).toMatchObject({ ready: false, reason: "not_connected" });
    expect(readiness.purposes.find((p) => p.purpose === "portal_ready")).toMatchObject({ ready: false, reason: "switched_off" });
  });

  test("an agent cannot see the section or call the endpoints; neither can a homeworker", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const homeworker = await seedHomeworker(agency.orgId);

    await signIn(page, agency.agentEmail);
    await page.goto("/agency/messages");
    await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("automatic-tab")).toHaveCount(0);

    const body = { templateName: null, templateLanguage: null, channelId: null, variables: {} };
    for (const who of ["agent", "homeworker"]) {
      const email = who === "agent" ? agency.agentEmail : homeworker.email;
      await expectLoginOk(request, email);
      expect((await request.get(SETTINGS)).status(), `${who} GET settings`).toBe(403);
      expect((await request.put(SETTINGS, { data: { autoChannel: "sms" } })).status(), `${who} PUT settings`).toBe(403);
      expect((await request.get(READINESS)).status(), `${who} GET readiness`).toBe(403);
      expect((await request.get(TEMPLATE("booking_confirmation"))).status(), `${who} GET template`).toBe(403);
      expect((await request.put(TEMPLATE("booking_confirmation"), { data: body })).status(), `${who} PUT template`).toBe(403);
    }
    // The agent's refused attempt changed nothing.
    const [org] = await queryRows<{ settings: Record<string, unknown> | null }>(`select settings from organization where id = $1`, [agency.orgId]);
    expect(org.settings?.messaging).toBeUndefined();
  });

  test("a manager of one agency cannot change another agency's channel or templates", async ({ request }) => {
    const a = await seedDealsAgency();
    const b = await seedDealsAgency();
    await expectLoginOk(request, a.adminEmail);
    expect((await request.put(SETTINGS, { data: { autoChannel: "sms" } })).status()).toBe(200);
    const [orgB] = await queryRows<{ settings: Record<string, unknown> | null }>(`select settings from organization where id = $1`, [b.orgId]);
    expect(orgB.settings?.messaging).toBeUndefined();
    await expectLoginOk(request, b.adminEmail);
    expect((await dataOf<{ autoChannel: string }>(await request.get(SETTINGS))).autoChannel).toBe("whatsapp");
  });

  test("the settings endpoint validates, and the general settings save cannot overwrite the channel", async ({ request }) => {
    const agency = await seedDealsAgency();
    await expectLoginOk(request, agency.adminEmail);
    expect((await request.put(SETTINGS, { data: { autoChannel: "carrier-pigeon" } })).status()).toBe(400);
    expect((await request.put(SETTINGS, { data: { autoChannel: "sms" } })).status()).toBe(200);
    // The agency profile screen saves general settings: a stale copy must not undo the choice.
    const patch = await request.patch("/api/v2/organizations/me", { data: { settings: { messaging: { autoChannel: "whatsapp" }, currency: "GBP" } } });
    expect(patch.status(), await patch.text()).toBeLessThan(300);
    expect((await dataOf<{ autoChannel: string }>(await request.get(SETTINGS))).autoChannel).toBe("sms");
    // Money has no place in a message template, and the portal link is required for "portal ready".
    const bad = (variables: unknown) => ({ templateName: "portal_ready_msg", templateLanguage: "en_GB", channelId: "fake-wa-channel", variables });
    expect((await request.put(TEMPLATE("departure_reminder"), { data: bad({ "1": { source: "balance_due" } }) })).status()).toBe(400);
    expect((await request.put(TEMPLATE("portal_ready"), { data: bad({ "1": { source: "client_first_name" } }) })).status()).toBe(400);
  });
});

test.describe("a booking is confirmed by the agency's channel", () => {
  test("WhatsApp ready (the default): exactly one template send to the customer's number, zero SMS", async ({ page }) => {
    const agency = await readyAgency();
    await fakeProviders.armConnexa(); // so a stray text would really be accepted, and counted
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ purpose: "booking_confirmation", channel: "whatsapp", status: "sent", reason: null, template_name: "booking_confirmed" });
    await settle(page);

    const sends = await fakeProviders.templateSends();
    expect(sends).toHaveLength(1);
    expect(sends[0].templateName).toBe("booking_confirmed");
    expect(sends[0].body).toMatchObject({ whatsapp_id: PHONE_DIGITS, channel_id: "fake-wa-channel", language: "en_GB" });
    expect(sends[0].body.variable_values?.["1"]).toBe(client.firstName);
    expect((sends[0].body.variable_values?.["2"] ?? "").length).toBeGreaterThan(0);
    expect(sends[0].body.contact_id).toBeUndefined();
    expect(await fakeProviders.sms()).toHaveLength(0);
    expect(await fakeProviders.textMessages()).toHaveLength(0);
    expect(await queryRows(`select 1 from sms_messages where client_id = $1`, [client.id])).toHaveLength(0);
    expect(await logRows(client.id)).toHaveLength(1); // and it stays one
  });

  test("two bookings for one customer within five minutes each get their own confirmation, about their own booking", async ({ page }) => {
    const agency = await readyAgency();
    const userId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request, { phoneNumber: PHONE });
    for (const ref of ["HAY-1111111", "HAY-2222222"]) {
      const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
      const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: ref, supplierRef: "TUI 1" } });
      expect(res.status(), await res.text()).toBe(201);
    }
    await expect.poll(async () => (await fakeProviders.templateSends()).length, { timeout: 20_000 }).toBe(2);
    await settle(page);
    expect(await fakeProviders.templateSends()).toHaveLength(2);
    expect((await logRows(client.id)).filter((r) => r.status === "sent")).toHaveLength(2);
    const keys = await queryRows<{ dedupe_key: string }>(`select dedupe_key from customer_message_log where client_id = $1`, [client.id]);
    expect(new Set(keys.map((k) => k.dedupe_key)).size).toBe(2); // a different key per booking
    expect(await fakeProviders.sms()).toHaveLength(0);
  });

  test("no template chosen: nothing goes to either provider, the skip is logged, and the page shows the red reason", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await fakeProviders.armConnexa();
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ channel: "whatsapp", status: "skipped", reason: "no_template" });
    await settle(page);
    expect(await fakeProviders.templateSends()).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
    expect(await queryRows(`select 1 from sms_messages where client_id = $1`, [client.id])).toHaveLength(0);

    await openAutomatic(page, agency.adminEmail);
    await expect(noteOf(page, "booking_confirmation")).toHaveText("Pick an approved template");
    await expect(noteOf(page, "booking_confirmation")).toHaveAttribute("data-tone", "red");
  });

  test("WhatsApp not connected: nothing is sent, and it does not fall back to SMS", async ({ page }) => {
    const agency = await seedDealsAgency();
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" } } });
    await fakeProviders.armConnexa();
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ channel: "whatsapp", status: "skipped", reason: "not_connected" });
    await settle(page);
    expect(await fakeProviders.calls()).toEqual([]);
  });

  test("the provider rejects the template: nothing else is tried", async ({ page }) => {
    const agency = await readyAgency();
    await fakeProviders.armConnexa();
    await fakeProviders.configure({ templateSendFails: true });
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ channel: "whatsapp", status: "skipped", reason: "send_failed" });
    await settle(page);
    expect(await fakeProviders.templateSends()).toHaveLength(1);
    expect(await fakeProviders.sms()).toHaveLength(0);
  });

  test("the SMS setting: exactly one SMS to the customer's number, zero WhatsApp", async ({ page, request }) => {
    const agency = await readyAgency();
    await fakeProviders.armConnexa();
    await expectLoginOk(request, agency.adminEmail);
    expect((await request.put(SETTINGS, { data: { autoChannel: "sms" } })).status()).toBe(200);
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ purpose: "booking_confirmation", channel: "sms", status: "sent" });
    await settle(page);

    const texts = await fakeProviders.sms();
    expect(texts).toHaveLength(1);
    expect(texts[0].to).toBe(PHONE_DIGITS);
    expect(texts[0].message).toContain("HAY-1234567");
    expect(await fakeProviders.templateSends()).toHaveLength(0);
    expect(await fakeProviders.textMessages()).toHaveLength(0);
    expect(await queryRows(`select 1 from sms_messages where client_id = $1 and status = 'sent'`, [client.id])).toHaveLength(1);
  });

  test("the SMS setting with the provider refusing: nothing falls back to WhatsApp", async ({ page }) => {
    const agency = await readyAgency();
    await setStoredChannel(agency.orgId, "sms"); // Connexa stays disarmed: it refuses the login
    const client = await book(page, agency);

    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ channel: "sms", status: "skipped", reason: "send_failed" });
    await settle(page);
    expect(await fakeProviders.templateSends()).toHaveLength(0);
    expect(await queryRows(`select status from sms_messages where client_id = $1`, [client.id])).toEqual([{ status: "failed" }]);
  });

  test("an opted-out customer gets nothing on either channel", async ({ page }) => {
    const agency = await readyAgency();
    await fakeProviders.armConnexa();
    const userId = await signIn(page, agency.agentEmail);

    for (const channel of ["whatsapp", "sms"] as const) {
      await setStoredChannel(agency.orgId, channel);
      const client = await apiCreateClient(page.request, { phoneNumber: PHONE });
      await optOut(client.id);
      const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
      const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: "HAY-1234567", supplierRef: "TUI 1" } });
      expect(res.status(), await res.text()).toBe(201);
      const [row] = await waitForLog(client.id);
      expect(row).toMatchObject({ channel, status: "skipped", reason: "opted_out" });
    }
    await settle(page);
    expect(await fakeProviders.templateSends()).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
  });

  test("a customer with no phone number gets nothing", async ({ page }) => {
    const agency = await readyAgency();
    const userId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request, { phoneNumber: PHONE });
    await queryRows(`update client_table set "phoneNumber" = '' where id = $1`, [client.id]);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
    const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: "HAY-1234567", supplierRef: "TUI 1" } });
    expect(res.status(), await res.text()).toBe(201);
    const [row] = await waitForLog(client.id);
    expect(row).toMatchObject({ status: "skipped", reason: "no_phone" });
    await settle(page);
    expect(await fakeProviders.calls()).toEqual([]);
  });

  test("the message type switched off sends nothing and writes no log row", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" } } });
    const client = await book(page, agency);
    await settle(page);
    expect(await fakeProviders.calls()).toEqual([]);
    expect(await logRows(client.id)).toHaveLength(0);
  });
});

test.describe("Forgotten your PIN? follows the agency's channel", () => {
  const reset = (request: import("@playwright/test").APIRequestContext, email: string, org: string) => request.post("/api/v2/portal/pin-reset", { data: { email, org } });

  test("on the SMS setting: one SMS with the link, even to an opted-out customer, and the same reply", async ({ request }) => {
    const customer = await seedPortalCustomer();
    await setStoredChannel(customer.orgId, "sms");
    await optOut(customer.clientId); // they asked for this one
    await fakeProviders.armConnexa();

    const real = await reset(request, customer.email, customer.slug);
    const ghost = await reset(request, `ghost-${customer.slug}@e2e.test`, customer.slug);
    expect(real.status()).toBe(ghost.status());
    expect(await real.text()).toBe(await ghost.text());

    await expect.poll(async () => (await fakeProviders.sms()).length, { timeout: 20_000 }).toBe(1);
    await expect.poll(async () => (await logRows(customer.clientId)).length).toBe(1);
    const texts = await fakeProviders.sms();
    expect(texts[0].to).toBe(PHONE_DIGITS);
    expect(texts[0].message).toContain("/portal/login?mt=");
    expect(await logRows(customer.clientId)).toEqual([expect.objectContaining({ purpose: "portal_sign_in", channel: "sms", status: "sent" })]);
    expect(await fakeProviders.templateSends()).toHaveLength(0);
    expect(await queryRows(`select 1 from portal_login_tokens where client_id = $1 and source = 'pin_reset'`, [customer.clientId])).toHaveLength(1);
    // Staff can read the sent-messages log: it keeps no live sign-in code, while the text that was sent had one.
    const sentCode = /mt=([^&\s]+)/.exec(texts[0].message)?.[1] ?? "";
    expect(sentCode.length).toBeGreaterThan(5);
    const [stored] = await queryRows<{ body: string }>(`select body from sms_messages where client_id = $1`, [customer.clientId]);
    expect(stored.body).toContain("mt=[redacted]");
    expect(stored.body).not.toContain(sentCode);
    expect(JSON.stringify(await logRows(customer.clientId))).not.toContain(sentCode);
  });

  test("on the SMS setting the per-email cap of 3 still holds", async ({ request }) => {
    const customer = await seedPortalCustomer();
    await setStoredChannel(customer.orgId, "sms");
    await fakeProviders.armConnexa();
    for (let i = 0; i < 4; i++) {
      expect((await reset(request, customer.email, customer.slug)).status()).toBe(200);
      await expect.poll(async () => (await logRows(customer.clientId)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(Math.min(i + 1, 3));
    }
    await expect.poll(async () => (await fakeProviders.sms()).length).toBe(3);
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await fakeProviders.sms()).toHaveLength(3);
  });

  test("on the default WhatsApp setting with no workspace: nothing is sent to anyone, and it is logged", async ({ request }) => {
    const customer = await seedPortalCustomer();
    await fakeProviders.armConnexa();
    expect((await reset(request, customer.email, customer.slug)).status()).toBe(200);
    await expect.poll(async () => (await logRows(customer.clientId)).length, { timeout: 20_000 }).toBe(1);
    expect(await logRows(customer.clientId)).toEqual([expect.objectContaining({ purpose: "portal_sign_in", channel: "whatsapp", status: "skipped", reason: "not_connected" })]);
    expect(await fakeProviders.calls()).toEqual([]);
    expect(await queryRows(`select 1 from portal_login_tokens where client_id = $1 and source = 'pin_reset'`, [customer.clientId])).toHaveLength(0);
  });
});

test.describe("other roles in the agency are unaffected", () => {
  test("a branch manager can read the readiness (managers share the rule)", async ({ request }) => {
    const agency = await seedDealsAgency();
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });
    await expectLoginOk(request, manager.email);
    expect((await request.get(READINESS)).status()).toBe(200);
  });
});

test.describe("The Send on switch", () => {
  const option = (page: Page, name: string) => page.getByTestId("auto-channel-segmented").getByRole("button", { name });

  const confirmDialog = (page: Page) => page.getByTestId("auto-channel-confirm");
  const confirmChange = (page: Page) => confirmDialog(page).getByRole("button", { name: "Change" }).click();

  test("asks before saving, and Cancel or Escape changes nothing and sends no request", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await openAutomatic(page, agency.adminEmail);
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET" && r.url().includes("/api/v2/")) writes.push(`${r.method()} ${r.url()}`);
    });

    await option(page, "Text message").click();
    await expect(confirmDialog(page)).toContainText("Send every automatic message by text message?");
    await confirmDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(confirmDialog(page)).toHaveCount(0);

    await option(page, "Text message").click();
    await expect(confirmDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirmDialog(page)).toHaveCount(0);

    await expect(option(page, "WhatsApp")).toHaveAttribute("aria-pressed", "true");
    expect(writes).toEqual([]);
    expect((await dataOf<{ autoChannel: string }>(await page.request.get(SETTINGS))).autoChannel).toBe("whatsapp");
  });

  test("shows the new value at once while the save is still going, and goes back when the save fails", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await openAutomatic(page, agency.adminEmail);
    await expect(option(page, "WhatsApp")).toHaveAttribute("aria-pressed", "true");

    // Hold the save, so what is on screen cannot have come from the server.
    let release: () => void = () => undefined;
    let fail = false;
    let held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/v2/**", async (route) => {
      if (route.request().method() !== "PUT" || !route.request().url().includes("booking_confirmation")) return route.fallback();
      await held;
      if (fail) return route.fulfill({ status: 500, json: { success: false, message: "Something went wrong" } });
      return route.fallback();
    });

    await option(page, "Text message").click();
    await confirmChange(page);
    await expect(option(page, "Text message")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("auto-channel-saving")).toBeVisible();
    await expect(option(page, "WhatsApp")).toBeDisabled();
    release();
    await expect(page.getByTestId("auto-channel-saving")).toBeHidden();
    await expect.poll(async () => (await dataOf<{ autoChannel: string }>(await page.request.get(SETTINGS))).autoChannel).toBe("sms");

    fail = true;
    held = new Promise<void>((resolve) => (release = resolve));
    await option(page, "WhatsApp").click();
    await confirmChange(page);
    await expect(option(page, "WhatsApp")).toHaveAttribute("aria-pressed", "true");
    release();
    await expect(page.getByTestId("auto-top-error")).toBeVisible();
    await expect(option(page, "Text message")).toHaveAttribute("aria-pressed", "true");
    await expect(option(page, "Text message")).toBeEnabled();
    expect((await dataOf<{ autoChannel: string }>(await page.request.get(SETTINGS))).autoChannel).toBe("sms");
  });
});

test.describe("The Edit pop-up", () => {
  const dialog = (page: Page) => page.getByTestId("auto-editor-dialog");
  const discard = (page: Page) => page.getByTestId("discard-dialog");

  test("opens for the row pressed, asks before losing changes, saves, and hands focus back", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId);
    await openAutomatic(page, agency.adminEmail);
    // No editor on the page until Edit is pressed.
    await expect(page.getByTestId("auto-editor")).toHaveCount(0);

    const edit = page.getByTestId("button-edit-out_of_hours");
    await edit.click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId("auto-editor")).toHaveAttribute("data-key", "out_of_hours");
    await expect(page.getByTestId("auto-editor-title")).toContainText(/out.of.hours/i);
    await expect(dialog(page).locator(":focus")).toHaveCount(1);

    // Nothing changed: Escape just closes, and focus is back on the row's button.
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(edit).toBeFocused();

    // With unsaved edits Escape asks first; keeping them leaves the pop-up and the text as they were.
    await edit.click();
    await page.getByTestId("textarea-auto-message").fill("We are closed just now.");
    await page.keyboard.press("Escape");
    await expect(discard(page)).toBeVisible();
    await discard(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByTestId("textarea-auto-message")).toHaveValue("We are closed just now.");

    // Discarding closes it and saves nothing.
    await page.getByTestId("button-auto-close").click();
    await discard(page).getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(edit).toBeFocused();
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1`, [agency.orgId])).toHaveLength(0);

    // Saving works from the pop-up, which stays open to say so and then closes without asking.
    await edit.click();
    await expect(page.getByTestId("textarea-auto-message")).toHaveValue("");
    await page.getByTestId("textarea-auto-message").fill("We are closed just now.");
    await page.getByTestId("button-save-auto").click();
    await expect(page.getByTestId("auto-saved")).toBeVisible();
    await expect(page.getByTestId("button-auto-close")).toHaveText("Close");
    await page.getByTestId("button-auto-close").click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1 and sms_body = $2`, [agency.orgId, "We are closed just now."])).toHaveLength(1);

    // The page is still usable: another row, from the staff-sent table, on a small screen.
    await page.setViewportSize({ width: 390, height: 640 });
    await page.getByTestId("button-edit-balance_new_date").click();
    await expect(page.getByTestId("auto-editor")).toHaveAttribute("data-key", "balance_new_date");
    await page.getByTestId("button-auto-close").click();
    await expect(dialog(page)).toHaveCount(0);
  });
});
