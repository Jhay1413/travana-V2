import "../helpers/test-db-env";
import type { APIRequestContext, Page } from "@playwright/test";
import { makeBooking, makeTransaction } from "../../server/v2/test/factories";
import { apiCreateClient, apiCreateQuoteDeal, dataOf, dbBookingFor, signIn } from "../helpers/deals";
import { FAKE_RECONNECT_TOKEN, fakeProviders } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { connectFakeWhatsapp, disconnectAll, logRows, saveAutoTemplate, setSendsevenToken, switchOn } from "../helpers/messaging";
import { API, CHANNEL_ID, apiApprovedTemplate, openMessages, seedMessagesAgency, uniqueTemplateName, type MessagesAgency } from "../helpers/messages";
import { queryRows, seedDealsAgency } from "../helpers/seed";
import { londonToday } from "../helpers/team";

/**
 * The Automatic messages tab: eight rows, switches that refuse without an approved template, the paused states, quiet hours, the days
 * box, "Coming up", and the old booking-confirmation path for an agency that never saved a rule. The one fake provider is reset and
 * its calls are counted, so this file runs in the serial lane.
 */

const KEYS = ["booking_confirmation", "portal_ready", "departure_reminder", "portal_sign_in", "quote_follow_up", "welcome_home", "birthday", "out_of_hours"] as const;
/** The balance messages staff send by hand from Balances: the server lists them after the automatic ones; the page shows them in their own table. */
const STAFF_KEYS = ["balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"] as const;

test.beforeEach(async () => {
  test.setTimeout(180_000);
  await fakeProviders.reset();
  await fakeProviders.armConnexa();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

interface AutoItem {
  key: string;
  on: boolean;
  canSwitchOn: boolean;
  state: string;
  stateReason: string | null;
  sentThisMonth: number;
  template: { name: string; status: string } | null;
}
interface AutoView {
  channel: string;
  schedulerEnabled: boolean;
  quietHours: { on: boolean };
  items: AutoItem[];
}

const view = async (request: APIRequestContext): Promise<AutoView> => dataOf<AutoView>(await request.get(API.autoMessages));
const itemOf = async (request: APIRequestContext, key: string): Promise<AutoItem> => (await view(request)).items.find((i) => i.key === key) as AutoItem;
const row = (page: Page, key: string) => page.getByTestId(`auto-row-${key}`);
const note = (page: Page, key: string) => page.getByTestId(`auto-note-${key}`);
const toggle = (page: Page, key: string) => page.getByTestId(`auto-switch-${key}`).getByRole("switch");

/** An approved two-detail template written through the app, as a manager. */
async function approvedTemplate(request: APIRequestContext): Promise<{ name: string; language: string }> {
  const name = uniqueTemplateName("auto");
  const t = await apiApprovedTemplate(request, name, "Hi {{1}}, your trip to {{2}} is on. Thank you", ["first_name", "destination"]);
  void t;
  const found = (await fakeProviders.templates()).find((x) => x.name === name);
  return { name, language: found?.language ?? "en" };
}

async function chooseTemplate(request: APIRequestContext, key: string, t: { name: string; language: string }): Promise<void> {
  await dataOf(await request.put(`${API.autoMessages}/${key}`, { data: { template: { name: t.name, channelId: CHANNEL_ID, language: t.language } } }));
}

async function book(page: Page, agency: MessagesAgency, phone = "07700900123") {
  const userId = await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request, { phoneNumber: phone });
  const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
  const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: "HAY-1234567", supplierRef: "TUI 1" } });
  expect(res.status(), await res.text()).toBe(201);
  expect(await dbBookingFor(deal.transactionId)).toBeTruthy();
  return client;
}

test.describe("the table", () => {
  test("lists the eight automatic messages, with the sign-in link always on and the rest off", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "automatic");
    for (const key of KEYS) await expect(row(page, key), key).toBeVisible();
    await expect(page.getByTestId("auto-table").getByRole("row")).toHaveCount(KEYS.length + 1);
    await expect(page.getByTestId("auto-always-on-portal_sign_in")).toHaveText("Always on");
    for (const key of KEYS.filter((k) => k !== "portal_sign_in")) await expect(note(page, key), key).toHaveText(/^(Off|Pick|Add|Write|Template|WhatsApp|Text)/);
    expect(await dataOf<AutoView>(await page.request.get(API.autoMessages)).then((v) => v.items.map((i) => i.key))).toEqual([...KEYS, ...STAFF_KEYS]);
    // The four built-in timings read in plain words.
    await expect(page.getByTestId("auto-when-departure_reminder")).toContainText("before departure");
    await expect(page.getByTestId("auto-when-quote_follow_up")).toContainText("after the quote is sent");
    await expect(page.getByTestId("auto-when-welcome_home")).toContainText("after they return home");
    await expect(page.getByTestId("auto-when-birthday")).toContainText("birthday");
    // Nothing was written just by looking.
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1`, [agency.orgId])).toHaveLength(0);
  });
});

test.describe("switching on", () => {
  test("a message cannot be switched on without an approved template: the switch is locked with the reason, and the server says 409", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "automatic");
    await expect(toggle(page, "booking_confirmation")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("auto-held-booking_confirmation")).toContainText("Can't switch on: Pick an approved template");
    // Pressing the locked switch does nothing (force: Playwright treats aria-disabled as not clickable).
    await toggle(page, "booking_confirmation").click({ force: true });
    await expect(note(page, "booking_confirmation")).toHaveText(/^Off|Pick an approved template/);
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1`, [agency.orgId])).toHaveLength(0);

    await expectLoginOk(page.request, agency.adminEmail);
    const refused = await page.request.put(`${API.autoMessages}/booking_confirmation/switch`, { data: { on: true } });
    expect(refused.status()).toBe(409);
    const body = (await refused.json()) as { code: string; reason: string };
    expect(body).toMatchObject({ code: "auto_message_blocked", reason: "pick_template" });
    expect((await itemOf(page.request, "booking_confirmation")).on).toBe(false);

    // A template that Meta has not approved yet cannot be chosen either.
    const waiting = uniqueTemplateName("wait");
    const draft = await dataOf<{ draftId: string }>(
      await page.request.post(`${API.templates}/drafts`, { data: { channelId: CHANNEL_ID, name: waiting, category: "UTILITY", header: null, body: "Hi {{1}}, your trip is on. Bye", footer: null, buttonText: null, details: ["first_name"] } }),
      201,
    );
    await dataOf(await page.request.post(`${API.templates}/drafts/${draft.draftId}/submit`));
    const pick = await page.request.put(`${API.autoMessages}/booking_confirmation`, { data: { template: { name: waiting, channelId: CHANNEL_ID, language: "en" } } });
    expect(pick.status(), await pick.text()).toBeGreaterThanOrEqual(400);
    expect((await page.request.put(`${API.autoMessages}/booking_confirmation/switch`, { data: { on: true } })).status()).toBe(409);
    // The sign-in link has no switch at all.
    expect((await page.request.put(`${API.autoMessages}/portal_sign_in/switch`, { data: { on: true } })).status()).toBe(409);
  });

  test("with an approved template chosen the switch turns on and the row reads On", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const template = await approvedTemplate(page.request);
    await openMessages(page, agency.adminEmail, "automatic");

    // Choose it through the editor, as a person would.
    await page.getByTestId("button-edit-booking_confirmation").click();
    await expect(page.getByTestId("auto-editor-title")).toContainText("Booking confirmation");
    await page.getByTestId(`auto-template-chip-${template.name}::${template.language}`).getByRole("button").click();
    await page.getByTestId("button-save-auto").click();
    await expect(page.getByTestId("auto-saved")).toBeVisible();
    await page.getByTestId("button-auto-close").click();
    await expect(page.getByTestId("auto-template-booking_confirmation")).toHaveText(template.name);
    await expect(toggle(page, "booking_confirmation")).not.toHaveAttribute("aria-disabled", "true");

    await toggle(page, "booking_confirmation").click();
    await expect(note(page, "booking_confirmation")).toHaveText("On");
    await expect(note(page, "booking_confirmation")).toHaveAttribute("data-tone", "green");
    expect(await itemOf(page.request, "booking_confirmation")).toMatchObject({ on: true, state: "sending" });
    // The count leaves out the always-on sign-in link (it has no switch): booking confirmation on makes it 1 of the 7 switchable ones.
    await expect(page.getByText(/^1 of 7$/).first()).toBeVisible();
    await expect(page.getByRole("tab", { name: /^Automatic messages/ })).toContainText("1 on");

    // And off again.
    await toggle(page, "booking_confirmation").click();
    await expect(note(page, "booking_confirmation")).toHaveText("Off");
    expect((await itemOf(page.request, "booking_confirmation")).on).toBe(false);
  });

  test("when the server refuses a switch (the template was paused at Meta after the page loaded) the row shows the server's own reason", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const template = await approvedTemplate(page.request);
    await chooseTemplate(page.request, "booking_confirmation", template);
    await openMessages(page, agency.adminEmail, "automatic");
    await expect(toggle(page, "booking_confirmation")).not.toHaveAttribute("aria-disabled", "true");
    // Meta pauses the template after the page was loaded: the switch still looks usable, the server says no.
    await fakeProviders.setTemplateStatus(template.name, "PAUSED");
    await toggle(page, "booking_confirmation").click();
    await expect(page.getByTestId("auto-row-error-booking_confirmation")).toContainText("has not been approved by Meta yet");
    expect((await itemOf(page.request, "booking_confirmation")).on).toBe(false);
  });

  test("a timed reminder switched on reads Paused when reminders are off on the server (the e2e server never sets the flag), with On never claimed", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const template = await approvedTemplate(page.request);
    await chooseTemplate(page.request, "departure_reminder", template);
    await dataOf(await page.request.put(`${API.autoMessages}/departure_reminder/switch`, { data: { on: true } }));
    const v = await view(page.request);
    // Whichever the server reports, the screen must say the same.
    await openMessages(page, agency.adminEmail, "automatic");
    if (!v.schedulerEnabled) {
      expect(v.items.find((i) => i.key === "departure_reminder")).toMatchObject({ on: true, state: "paused", stateReason: "scheduler_off" });
      await expect(note(page, "departure_reminder")).toHaveText("Paused: reminders are switched off on the server");
      await expect(note(page, "departure_reminder")).toHaveAttribute("data-tone", "amber");
      await expect(page.getByTestId("auto-scheduler-off")).toBeVisible();
      // The event messages are not held back by the scheduler.
      await expect(note(page, "portal_ready")).not.toContainText("scheduler");
    } else {
      await expect(note(page, "departure_reminder")).toHaveText("On");
      await expect(page.getByTestId("auto-scheduler-off")).toHaveCount(0);
    }
  });

  test("a dropped WhatsApp connection leaves the message on but Paused in amber, and nothing is sent", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const template = await approvedTemplate(page.request);
    await chooseTemplate(page.request, "booking_confirmation", template);
    await dataOf(await page.request.put(`${API.autoMessages}/booking_confirmation/switch`, { data: { on: true } }));
    expect((await itemOf(page.request, "booking_confirmation")).state).toBe("sending");

    // The connection drops (the fake now says "needs reconnecting" for this agency's token).
    await setSendsevenToken(agency.orgId, FAKE_RECONNECT_TOKEN);
    await openMessages(page, agency.adminEmail, "automatic");
    await expect(note(page, "booking_confirmation")).toHaveText("Paused: WhatsApp needs reconnecting");
    await expect(note(page, "booking_confirmation")).toHaveAttribute("data-tone", "amber");
    await expect(page.getByTestId("auto-switch-booking_confirmation")).toHaveAttribute("data-checked", "true");
    expect(await itemOf(page.request, "booking_confirmation")).toMatchObject({ on: true, state: "paused", stateReason: "needs_reconnect" });

    // A booking now sends nothing at all, on either channel.
    await fakeProviders.reset();
    await fakeProviders.armConnexa();
    const client = await book(page, agency);
    await new Promise((r) => setTimeout(r, 3_000));
    // Nothing was delivered (the fake refuses the sends of an invalidated login, as the real provider does)...
    expect(await fakeProviders.deliveredTemplateSends()).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
    expect((await logRows(client.id)).filter((r) => r.status === "sent")).toHaveLength(0);
    // ...and a message that is "Paused" must not even be attempted: no send of any kind may reach the provider.
    expect(await fakeProviders.templateSends(), "a Paused message must not try to send").toHaveLength(0);
    expect(await fakeProviders.textMessages()).toHaveLength(0);
  });
});

test.describe("quiet hours, days and coming up", () => {
  test("the quiet hours switch persists and updates the hero tile's sub-line", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "automatic");
    await expect(page.getByText("Sending at any time")).toBeVisible();
    await expect(page.getByTestId("auto-quiet-switch")).toHaveAttribute("data-checked", "false");
    await page.getByTestId("auto-quiet-switch").getByRole("switch").click();
    await expect(page.getByTestId("auto-quiet-switch")).toHaveAttribute("data-checked", "true");
    await expect(page.getByText("Quiet hours 9pm to 8am")).toBeVisible();
    expect((await view(page.request)).quietHours.on).toBe(true);
    await page.reload();
    await expect(page.getByTestId("auto-quiet-switch")).toHaveAttribute("data-checked", "true", { timeout: 60_000 });
    await expect(page.getByText("Quiet hours 9pm to 8am")).toBeVisible();
    await page.getByTestId("auto-quiet-switch").getByRole("switch").click();
    await expect(page.getByText("Sending at any time")).toBeVisible();
    expect((await view(page.request)).quietHours.on).toBe(false);
  });

  test("the days box is hidden for the birthday and booking confirmation messages and shown for timed ones", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "automatic");
    for (const key of ["birthday", "booking_confirmation", "portal_ready", "out_of_hours"]) {
      await page.getByTestId(`button-edit-${key}`).click();
      await expect(page.getByTestId("auto-editor")).toHaveAttribute("data-key", key);
      await expect(page.getByTestId("input-auto-days"), key).toHaveCount(0);
      await page.getByTestId("button-auto-close").click();
    }
    for (const key of ["departure_reminder", "quote_follow_up", "welcome_home"]) {
      await page.getByTestId(`button-edit-${key}`).click();
      await expect(page.getByTestId("auto-editor")).toHaveAttribute("data-key", key);
      await expect(page.getByTestId("input-auto-days"), key).toBeVisible();
      await page.getByTestId("button-auto-close").click();
    }
    // Days are checked in each message's own range.
    await page.getByTestId("button-edit-quote_follow_up").click();
    await page.getByTestId("input-auto-days").fill("31");
    await expect(page.getByTestId("auto-days-error")).toBeVisible();
    await expect(page.getByTestId("button-save-auto")).toBeDisabled();
    await page.getByTestId("input-auto-days").fill("3");
    await expect(page.getByTestId("auto-days-error")).toHaveCount(0);
    await expectLoginOk(page.request, agency.adminEmail);
    expect((await page.request.put(`${API.autoMessages}/birthday`, { data: { days: 2 } })).status()).toBeGreaterThanOrEqual(400);
    expect((await page.request.put(`${API.autoMessages}/quote_follow_up`, { data: { days: 31 } })).status()).toBe(400);
  });

  test("'Coming up' lists a seeded booking due in the next 7 days and says so when nothing is due", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const template = await approvedTemplate(page.request);
    await chooseTemplate(page.request, "departure_reminder", template);
    await dataOf(await page.request.put(`${API.autoMessages}/departure_reminder`, { data: { days: 3 } }));
    await dataOf(await page.request.put(`${API.autoMessages}/departure_reminder/switch`, { data: { on: true } }));

    await openMessages(page, agency.adminEmail, "automatic");
    await page.getByTestId("button-edit-departure_reminder").click();
    await expect(page.getByTestId("auto-upcoming-empty")).toHaveText("Nothing due in the next 7 days");

    // A booking that leaves in 5 days sends in 2; one leaving in 60 days is not in the window.
    const client = await apiCreateClient(page.request, { firstName: "Dora", phoneNumber: "07700900123" });
    const far = await apiCreateClient(page.request, { firstName: "Faye", phoneNumber: "07700900124" });
    const seedBooking = async (clientId: string, plusDays: number, title: string) => {
      const txn = await makeTransaction({ user_id: agency.agentId, org_id: agency.orgId, branch_id: agency.branchId, client_id: clientId, status: "on_booking" });
      await makeBooking({ transaction_id: txn.id, hays_ref: "HAY-7654321", supplier_ref: "S1", travel_date: addDays(plusDays), title, sales_price: "1000.00", adult: 2 });
    };
    await seedBooking(client.id, 5, "Dora in Rhodes");
    await seedBooking(far.id, 60, "Faye in Faro");

    await page.reload();
    await expect(page.getByTestId("automatic-tab")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("button-edit-departure_reminder").click();
    await expect(page.getByTestId("auto-upcoming-rows")).toContainText("Dora");
    await expect(page.getByTestId("auto-upcoming-rows")).not.toContainText("Faye");
    await expect(page.getByTestId("auto-upcoming-row-0")).toContainText(/\d/);
    await page.getByTestId("button-auto-close").click();
    // An event message has no schedule to show.
    await page.getByTestId("button-edit-booking_confirmation").click();
    await expect(page.getByTestId("auto-upcoming-event")).toBeVisible();
  });
});

function addDays(n: number): string {
  const d = new Date(`${londonToday()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

test.describe("an agency that saved no rule behaves exactly as before", () => {
  test("booking confirmation still goes out as one WhatsApp template (legacy switch), and the page shows it on without writing a rule", async ({ page }) => {
    const agency = await seedMessagesAgency({ connect: false });
    await connectFakeWhatsapp(agency.orgId);
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } });

    const client = await book(page, agency);
    await expect.poll(async () => (await fakeProviders.templateSends()).length, { timeout: 20_000 }).toBe(1);
    expect((await fakeProviders.templateSends())[0].templateName).toBe("booking_confirmed");
    expect(await fakeProviders.sms()).toHaveLength(0);
    expect((await logRows(client.id))[0]).toMatchObject({ purpose: "booking_confirmation", channel: "whatsapp", status: "sent" });
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1`, [agency.orgId])).toHaveLength(0);

    await openMessages(page, agency.adminEmail, "automatic");
    await expect(note(page, "booking_confirmation")).toHaveText("On");
    await expect(page.getByTestId("auto-sent-booking_confirmation")).toHaveText("1 sent");
    await expect(toggle(page, "booking_confirmation")).toHaveAttribute("aria-checked", "true");
    expect(await queryRows(`select 1 from auto_message_rules where org_id = $1`, [agency.orgId])).toHaveLength(0);
    void seedDealsAgency;
  });
});
