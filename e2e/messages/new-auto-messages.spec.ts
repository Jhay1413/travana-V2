import "../helpers/test-db-env";
import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { makeBooking, makeTransaction } from "../../server/v2/test/factories";
import { apiCreateClient, apiCreateQuoteDeal, dataOf, signIn } from "../helpers/deals";
import { fakeProviders } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { openCustomerDevice, seedPortalCustomerInAgency } from "../helpers/inbox-portal";
import { disconnectAll, logRows, optOut, saveAutoTemplate, switchOn } from "../helpers/messaging";
import {
  API,
  CHANNEL_ID,
  apiApprovedTemplate,
  postInboundWebhook,
  providerCallCount,
  runRelease,
  runSweep,
  seedMessagesAgency,
  setBranchOpeningHoursClosedNow,
  textsTo,
  uniqueTemplateName,
  type MessagesAgency,
} from "../helpers/messages";
import { queryRows } from "../helpers/seed";
import { addDays, londonToday } from "../helpers/team";

/**
 * The four new automatic messages (quote follow-up, welcome home, birthday wishes, out-of-hours reply) and the quiet-hours release.
 * Every one is OFF until a manager switches it on. The daily sweep and the 08:00 release run inside this spec process, pointed at the
 * loopback fakes (helpers/messages.ts pointWorkerAtFakes); only the agency's own switches decide what is sent. The one fake provider is counted, so this file runs in the serial lane.
 */

test.beforeEach(async () => {
  test.setTimeout(240_000);
  await fakeProviders.reset();
  await fakeProviders.armConnexa();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

let phoneCounter = Math.floor(Math.random() * 400) + 100;
/** A fresh 11 digit number and the digits the fake sees (so one test's sends are told apart from another's). */
function newPhone(): { local: string; digits: string } {
  phoneCounter += 1;
  const tail = String(phoneCounter).padStart(3, "0");
  return { local: `07700901${tail}`, digits: `44770090${"1"}${tail}` };
}

const sendsTo = async (digits: string) => (await fakeProviders.templateSends()).filter((s) => s.body.whatsapp_id === digits);
const allSends = async () => (await fakeProviders.templateSends()).length;

/** An approved template written through the app, a rule configured for the message, optionally switched on. */
async function configureRule(request: APIRequestContext, key: string, opts: { days?: number; details: string[]; body: string; on: boolean }): Promise<string> {
  const name = uniqueTemplateName(key.slice(0, 6));
  await apiApprovedTemplate(request, name, opts.body, opts.details);
  const language = (await fakeProviders.templates()).find((t) => t.name === name)?.language ?? "en";
  await dataOf(await request.put(`${API.autoMessages}/${key}`, { data: { ...(opts.days !== undefined ? { days: opts.days } : {}), template: { name, channelId: CHANNEL_ID, language } } }));
  if (opts.on) await dataOf(await request.put(`${API.autoMessages}/${key}/switch`, { data: { on: true } }));
  return name;
}

async function ruleState(request: APIRequestContext, key: string): Promise<{ on: boolean; state: string; stateReason: string | null }> {
  return (await dataOf<{ items: { key: string; on: boolean; state: string; stateReason: string | null }[] }>(await request.get(API.autoMessages))).items.find((i) => i.key === key) as {
    on: boolean;
    state: string;
    stateReason: string | null;
  };
}

const homeworkerBranch = async (agency: MessagesAgency): Promise<string> => agency.homeworkerBranchId;

/** Signs in as the agent and makes a quote with a public link, "sent" `daysAgo` UK days ago, for a new client. */
async function sentQuote(page: Page, agency: MessagesAgency, daysAgo: number, phone: string): Promise<{ clientId: string; quoteId: string; firstName: string }> {
  const userId = await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request, { phoneNumber: phone });
  const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
  await dataOf(await page.request.post(`/api/v2/quote-share/${deal.quoteId}/generate-token`));
  await queryRows(`update quote_table set quote_sent_at = $2::timestamptz, quote_sent_via = 'sms' where id = $1`, [deal.quoteId, `${addDays(londonToday(), -daysAgo)}T12:00:00Z`]);
  return { clientId: client.id, quoteId: deal.quoteId, firstName: client.firstName };
}

test.describe("quote follow-up", () => {
  test("off sends nothing; on sends exactly one to the right client and a second run none; opted-out, homeworker-handled and viewed quotes get nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const good = newPhone();
    const optedOut = newPhone();
    const hw = newPhone();
    const viewed = newPhone();
    const goodQuote = await sentQuote(page, agency, 2, good.local);
    const outQuote = await sentQuote(page, agency, 2, optedOut.local);
    const hwQuote = await sentQuote(page, agency, 2, hw.local);
    const viewedQuote = await sentQuote(page, agency, 2, viewed.local);
    await optOut(outQuote.clientId);
    await queryRows(`update client_table set branch_id = $2 where id = $1`, [hwQuote.clientId, await homeworkerBranch(agency)]);
    await queryRows(`insert into quote_views (id, quote_id, viewed_at) values ($1, $2, $3::timestamptz)`, [randomUUID(), viewedQuote.quoteId, `${addDays(londonToday(), -1)}T12:00:00Z`]);

    await expectLoginOk(page.request, agency.adminEmail);
    // Rule configured but OFF: the sweep reads, and sends nothing.
    const name = await configureRule(page.request, "quote_follow_up", { days: 2, details: ["first_name", "destination"], body: "Hi {{1}}, did you see your quote for {{2}}? Reply any time", on: false });
    expect(await ruleState(page.request, "quote_follow_up")).toMatchObject({ on: false, state: "off" });
    const summaryOff = await runSweep();
    expect(await allSends(), `sweep with the rule off: ${JSON.stringify(summaryOff)}`).toBe(0);
    await dataOf(await page.request.put(`${API.autoMessages}/quote_follow_up/switch`, { data: { on: true } }));

    // Switched on and the sweep running: exactly one message, to the right client, with the right template.
    const summary = await runSweep();
    const sends = await sendsTo(good.digits);
    expect(sends, JSON.stringify(summary)).toHaveLength(1);
    expect(sends[0].templateName).toBe(name);
    expect(sends[0].body.variable_values?.["1"]).toBe(goodQuote.firstName);
    expect(await allSends()).toBe(1);
    for (const digits of [optedOut.digits, hw.digits, viewed.digits]) expect(await sendsTo(digits), digits).toHaveLength(0);
    expect((await logRows(goodQuote.clientId)).filter((r) => r.status === "sent")).toHaveLength(1);
    expect(await queryRows(`select 1 from auto_message_sends where org_id = $1 and purpose = 'quote_follow_up'`, [agency.orgId])).toHaveLength(1);

    // A second run sends none.
    await runSweep();
    expect(await allSends()).toBe(1);
  });

  test("a quote sent on a different day than the rule's days gets nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const phone = newPhone();
    await sentQuote(page, agency, 5, phone.local);
    await expectLoginOk(page.request, agency.adminEmail);
    await configureRule(page.request, "quote_follow_up", { days: 2, details: ["first_name", "destination"], body: "Hi {{1}}, did you see your quote for {{2}}? Reply any time", on: true });
    await runSweep();
    expect(await allSends()).toBe(0);
  });
});

test.describe("welcome home", () => {
  test("sends once to a client N days after they return; nothing while off; opted-out, homeworker-handled and lost bookings get nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const userId = await signIn(page, agency.agentEmail);
    const phones = { good: newPhone(), optedOut: newPhone(), hw: newPhone(), lost: newPhone() };
    const returnedOn = addDays(londonToday(), -1); // N = 1 day after they returned
    const travel = addDays(returnedOn, -7); // a 7 night trip
    const seed = async (phone: string): Promise<{ clientId: string; bookingId: string; firstName: string }> => {
      const client = await apiCreateClient(page.request, { phoneNumber: phone });
      const txn = await makeTransaction({ user_id: userId, org_id: agency.orgId, branch_id: agency.branchId, client_id: client.id, status: "on_booking" });
      const b = await makeBooking({ transaction_id: txn.id, hays_ref: "HAY-1234567", supplier_ref: "S1", travel_date: travel, num_of_nights: 7, title: "Welcome home trip", sales_price: "1000.00", adult: 2 });
      return { clientId: client.id, bookingId: b.id, firstName: client.firstName };
    };
    const good = await seed(phones.good.local);
    const out = await seed(phones.optedOut.local);
    const hw = await seed(phones.hw.local);
    const lost = await seed(phones.lost.local);
    await optOut(out.clientId);
    await queryRows(`update client_table set branch_id = $2 where id = $1`, [hw.clientId, await homeworkerBranch(agency)]);
    await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [lost.bookingId]);

    await expectLoginOk(page.request, agency.adminEmail);
    const name = await configureRule(page.request, "welcome_home", { days: 1, details: ["first_name", "destination"], body: "Welcome home {{1}}! We hope {{2}} was wonderful", on: false });
    await runSweep();
    expect(await allSends(), "welcome home with the rule off").toBe(0);

    await dataOf(await page.request.put(`${API.autoMessages}/welcome_home/switch`, { data: { on: true } }));
    const summary = await runSweep();
    const sends = await sendsTo(phones.good.digits);
    expect(sends, JSON.stringify(summary)).toHaveLength(1);
    expect(sends[0].templateName).toBe(name);
    expect(sends[0].body.variable_values?.["1"]).toBe(good.firstName);
    expect(await allSends()).toBe(1);
    await runSweep();
    expect(await allSends()).toBe(1);
  });
});

test.describe("birthday wishes", () => {
  test("sends on the client's birthday once, only to clients who allow marketing and are still active; nothing while off", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.agentEmail);
    const today = londonToday();
    const monthDay = today.slice(5);
    const phones = { good: newPhone(), optedOut: newPhone(), deleted: newPhone(), hw: newPhone(), other: newPhone() };
    const client = async (phone: string, dob: string) => {
      const c = await apiCreateClient(page.request, { phoneNumber: phone });
      await queryRows(`update client_table set "DOB" = $2::date where id = $1`, [c.id, dob]);
      return c;
    };
    const good = await client(phones.good.local, `1985-${monthDay}`);
    const out = await client(phones.optedOut.local, `1985-${monthDay}`);
    const gone = await client(phones.deleted.local, `1985-${monthDay}`);
    const hw = await client(phones.hw.local, `1985-${monthDay}`);
    await client(phones.other.local, `1985-${addDays(today, 3).slice(5)}`); // somebody else's birthday
    await optOut(out.id);
    await queryRows(`update client_table set deleted_at = now() where id = $1`, [gone.id]);
    await queryRows(`update client_table set branch_id = $2 where id = $1`, [hw.id, await homeworkerBranch(agency)]);

    await expectLoginOk(page.request, agency.adminEmail);
    const name = await configureRule(page.request, "birthday", { details: ["first_name"], body: "Happy birthday {{1}}! Warm wishes from all of us", on: false });
    await runSweep();
    expect(await allSends(), "birthday with the rule off").toBe(0);

    await dataOf(await page.request.put(`${API.autoMessages}/birthday/switch`, { data: { on: true } }));
    const summary = await runSweep();
    const sends = await sendsTo(phones.good.digits);
    expect(sends, JSON.stringify(summary)).toHaveLength(1);
    expect(sends[0].templateName).toBe(name);
    expect(sends[0].body.variable_values?.["1"]).toBe(good.firstName);
    expect(await allSends()).toBe(1);
    await runSweep();
    expect(await allSends()).toBe(1);
    expect(await queryRows(`select period_key from auto_message_sends where org_id = $1 and purpose = 'birthday'`, [agency.orgId])).toEqual([{ period_key: today.slice(0, 4) }]);
  });
});

test.describe("out-of-hours reply", () => {
  const SECRET = "e2e-webhook-secret-out-of-hours";
  const REPLY = "Thanks for your message. The shop is closed right now and we will reply when we open.";

  /** An agency whose default shop is closed right now, with the webhook secret the signed delivery is checked against. */
  async function closedAgency(): Promise<MessagesAgency> {
    const agency = await seedMessagesAgency({ webhookSecret: SECRET });
    await setBranchOpeningHoursClosedNow(agency.branchId);
    return agency;
  }

  const inbound = (agency: MessagesAgency, conversationId: string, contactId: string) =>
    postInboundWebhook({ orgId: agency.orgId, secret: SECRET, conversationId, contactId, text: "Hello, are you there?" });

  test("with the rule on, one customer message gets exactly one automatic reply (meta source travana-auto) and a second gets none", async ({ page }) => {
    const agency = await closedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours/switch`, { data: { on: true } }));
    const conv = `conv-ooh-${randomUUID().slice(0, 8)}`;

    expect(await inbound(agency, conv, `contact-${conv}`)).toBe(200);
    await expect.poll(async () => (await textsTo(conv)).length, { timeout: 20_000 }).toBe(1);
    const [reply] = await textsTo(conv);
    expect(reply.text).toBe(REPLY);
    expect(reply.meta?.source).toBe("travana-auto");
    // It went out as plain text on the fake's WhatsApp channel, never as a template or an SMS.
    expect(await allSends()).toBe(0);
    expect(await fakeProviders.sms()).toHaveLength(0);

    // A second message in the same closed period gets no second reply.
    expect(await inbound(agency, conv, `contact-${conv}`)).toBe(200);
    await new Promise((r) => setTimeout(r, 2_500));
    expect(await textsTo(conv)).toHaveLength(1);
    // A different conversation is its own chat: it does get one.
    const other = `conv-ooh-${randomUUID().slice(0, 8)}`;
    expect(await inbound(agency, other, `contact-${other}`)).toBe(200);
    await expect.poll(async () => (await textsTo(other)).length, { timeout: 20_000 }).toBe(1);
    expect(await queryRows(`select 1 from auto_message_sends where org_id = $1 and purpose = 'out_of_hours'`, [agency.orgId])).toHaveLength(2);
  });

  test("with the rule off nothing is sent, and a shop that is open sends nothing even with the rule on", async ({ page }) => {
    const agency = await closedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    // Saved but not switched on.
    const off = `conv-ooh-${randomUUID().slice(0, 8)}`;
    expect(await inbound(agency, off, `contact-${off}`)).toBe(200);
    await new Promise((r) => setTimeout(r, 2_500));
    expect(await textsTo(off)).toHaveLength(0);

    // Switched on, but the shop is open all day now.
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours/switch`, { data: { on: true } }));
    const hours = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => ({ day, open: true, openTime: "00:00", closeTime: "23:59" }));
    await queryRows(`update branches set opening_hours = $2::jsonb where id = $1`, [agency.branchId, JSON.stringify(hours)]);
    const open = `conv-ooh-${randomUUID().slice(0, 8)}`;
    expect(await inbound(agency, open, `contact-${open}`)).toBe(200);
    await new Promise((r) => setTimeout(r, 2_500));
    expect(await textsTo(open)).toHaveLength(0);
  });

  test("an unsigned or wrongly signed delivery is refused and never answered", async ({ page }) => {
    const agency = await closedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours/switch`, { data: { on: true } }));
    const conv = `conv-ooh-${randomUUID().slice(0, 8)}`;
    const status = await postInboundWebhook({ orgId: agency.orgId, secret: "the-wrong-secret", conversationId: conv, contactId: `contact-${conv}`, text: "hi" });
    expect(status).toBe(401);
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await textsTo(conv)).toHaveLength(0);
  });

  test("a message written in the Customer Hub gets one automatic reply in the chat, and a second message none", async ({ page, browser, baseURL }) => {
    const agency = await closedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours/switch`, { data: { on: true } }));
    const customer = await seedPortalCustomerInAgency(agency, { firstName: "Hub" });
    const device = await openCustomerDevice(browser, baseURL, customer);
    try {
      await device.send("Anyone there?");
      const fromUs = () => queryRows<{ text: string; sender: string }>(`select text, sender from portal_messages where client_id = $1 and sender <> 'client' order by created_at`, [customer.clientId]);
      await expect.poll(async () => (await fromUs()).length, { timeout: 20_000 }).toBe(1);
      expect((await fromUs())[0].text).toBe(REPLY);
      await device.send("Hello again");
      await new Promise((r) => setTimeout(r, 2_500));
      expect(await fromUs()).toHaveLength(1);
    } finally {
      await device.close();
    }
    // The Customer Hub path never touches the providers.
    expect(await providerCallCount(), "messages sent to a provider").toBe(0);
  });

  test("the Customer Hub message with the rule off gets no reply", async ({ page, browser, baseURL }) => {
    const agency = await closedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    const customer = await seedPortalCustomerInAgency(agency, { firstName: "Hub" });
    const device = await openCustomerDevice(browser, baseURL, customer);
    try {
      await device.send("Anyone there?");
      await new Promise((r) => setTimeout(r, 2_500));
      expect(await queryRows(`select 1 from portal_messages where client_id = $1 and sender <> 'client'`, [customer.clientId])).toHaveLength(0);
    } finally {
      await device.close();
    }
  });

  test("the switch cannot be turned on while the shop has no opening hours (the row says why)", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await queryRows(`update branches set opening_hours = '[]'::jsonb where id = $1`, [agency.branchId]);
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: REPLY } }));
    const refused = await page.request.put(`${API.autoMessages}/out_of_hours/switch`, { data: { on: true } });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: "no_opening_hours" });
  });
});

test.describe("quiet hours release", () => {
  /** A held booking confirmation: the legacy switch and template are set, a booking exists, a row waits with release_at in the past. */
  async function heldBooking(page: Page): Promise<{ agency: MessagesAgency; clientId: string; bookingId: string; heldId: string; digits: string; firstName: string }> {
    const agency = await seedMessagesAgency();
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } });
    const userId = await signIn(page, agency.agentEmail);
    const phone = newPhone();
    const client = await apiCreateClient(page.request, { phoneNumber: phone.local });
    const txn = await makeTransaction({ user_id: userId, org_id: agency.orgId, branch_id: agency.branchId, client_id: client.id, status: "on_booking" });
    const b = await makeBooking({ transaction_id: txn.id, hays_ref: "HAY-7654321", supplier_ref: "S1", travel_date: addDays(londonToday(), 60), title: "Held trip", sales_price: "1000.00", adult: 2 });
    const heldId = randomUUID();
    await queryRows(
      `insert into deferred_customer_messages (id, org_id, client_id, purpose, payload, release_at, status) values ($1, $2, $3, 'booking_confirmation', $4::jsonb, now() - interval '5 minutes', 'held')`,
      [heldId, agency.orgId, client.id, JSON.stringify({ orgId: agency.orgId, clientId: client.id, purpose: "booking_confirmation", triggerSource: "booking.convertQuoteToBooking", channel: "whatsapp", context: { bookingId: b.id } })],
    );
    return { agency, clientId: client.id, bookingId: b.id, heldId, digits: phone.digits, firstName: client.firstName };
  }

  const statusOf = async (id: string) => (await queryRows<{ status: string }>(`select status from deferred_customer_messages where id = $1`, [id]))[0].status;

  test("a held message whose time has come is sent once, and a second run sends nothing", async ({ page }) => {
    const h = await heldBooking(page);
    const first = await runRelease();
    expect(first).toMatchObject({ released: 1, cancelled: 0 });
    const sends = await sendsTo(h.digits);
    expect(sends).toHaveLength(1);
    expect(sends[0].templateName).toBe("booking_confirmed");
    expect(sends[0].body.variable_values?.["1"]).toBe(h.firstName);
    expect(await statusOf(h.heldId)).toBe("released");
    expect((await logRows(h.clientId)).filter((r) => r.status === "sent")).toHaveLength(1);

    const second = await runRelease();
    expect(second).toMatchObject({ released: 0 });
    expect(await sendsTo(h.digits)).toHaveLength(1);
  });

  test("a held message whose booking was made LOST is cancelled, not sent", async ({ page }) => {
    const h = await heldBooking(page);
    await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [h.bookingId]);
    const summary = await runRelease();
    expect(summary).toMatchObject({ released: 0, cancelled: 1 });
    expect(await statusOf(h.heldId)).toBe("cancelled");
    expect(await allSends()).toBe(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
  });

  test("a held message for a client who has since opted out is released but not sent (the normal checks run again)", async ({ page }) => {
    const h = await heldBooking(page);
    await optOut(h.clientId);
    await runRelease();
    expect(await sendsTo(h.digits)).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
    expect((await logRows(h.clientId)).filter((r) => r.status === "sent")).toHaveLength(0);
  });

  test("a message that is not due yet stays held", async ({ page }) => {
    const h = await heldBooking(page);
    await queryRows(`update deferred_customer_messages set release_at = now() + interval '3 hours' where id = $1`, [h.heldId]);
    await runRelease();
    expect(await statusOf(h.heldId)).toBe("held");
    expect(await allSends()).toBe(0);
  });

  test("quiet hours on holds a real booking confirmation until morning (only provable while the UK clock is inside 21:00 to 08:00)", async ({ page }) => {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/London" }).format(new Date()));
    test.skip(hour >= 8 && hour < 21, "the HOLD path needs the UK clock inside 21:00 to 08:00; it is covered by unit tests with a passed-in clock");
    const agency = await seedMessagesAgency();
    await switchOn(agency.orgId, "on_booking_create", "booking_confirmation");
    await saveAutoTemplate(agency.orgId, "booking_confirmation", { templateName: "booking_confirmed", variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } });
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.put(`${API.autoMessages}/quiet-hours`, { data: { on: true } }));
    const userId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request, { phoneNumber: newPhone().local });
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId);
    const res = await page.request.post(`/api/v2/bookings/convert/${deal.quoteId}`, { data: { haysRef: "HAY-1234567", supplierRef: "TUI 1" } });
    expect(res.status(), await res.text()).toBe(201);
    await expect.poll(async () => (await queryRows(`select 1 from deferred_customer_messages where org_id = $1 and status = 'held'`, [agency.orgId])).length, { timeout: 20_000 }).toBe(1);
    expect(await allSends()).toBe(0);
  });
});
