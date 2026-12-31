import { randomUUID } from "node:crypto";
import { request as playwrightRequest, type Page } from "@playwright/test";
import { apiCreateClient, apiCreateQuoteDeal, dataOf, signIn } from "../helpers/deals";
import { FAKE_OPEN_WINDOW_CONTACT_PREFIX, fakeProviders } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { disconnectAll, saveQuoteTemplate } from "../helpers/messaging";
import { API, openMessages, providerCallCount, seedMessagesAgency, type MessagesAgency } from "../helpers/messages";
import { queryRows } from "../helpers/seed";

/**
 * The Quote link message tab, and what a real quote send then produces on the fakes. The one fake SMS / WhatsApp provider is
 * reset and armed here and its call log is counted, so this file runs in the serial lane (helpers/lanes.ts).
 */

const SEND = "/api/v2/customer-messaging/send";
const AGENT_PHONE = "07700900123";

test.beforeEach(async () => {
  test.setTimeout(180_000);
  await fakeProviders.reset();
  await fakeProviders.armConnexa();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

const messageBox = (page: Page) => page.getByTestId("textarea-quote-message");
const save = (page: Page) => page.getByTestId("button-save-quote-message");

/** A quote with a public link for a new client, made by the agency's agent. The page is left signed in as that agent. */
async function quoteFor(page: Page, agency: MessagesAgency, opts: { linkToOpenWindow?: boolean; linkedNumber?: string } = {}): Promise<{ clientId: string; quoteId: string; title: string; firstName: string }> {
  const userId = await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request, { phoneNumber: AGENT_PHONE });
  const title = `Quote for ${client.surename}`;
  const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId, { title });
  await dataOf(await page.request.post(`/api/v2/quote-share/${deal.quoteId}/generate-token`));
  if (opts.linkToOpenWindow) {
    const contactId = `${FAKE_OPEN_WINDOW_CONTACT_PREFIX}${client.id.slice(0, 8)}`;
    // The linked contact carries the client's own number unless a test says otherwise.
    await fakeProviders.configure({ contactPhones: { [contactId]: opts.linkedNumber ?? AGENT_PHONE } });
    await queryRows(`insert into sendseven_contact_links (id, org_id, sendseven_contact_id, client_id) values ($1, $2, $3, $4)`, [
      randomUUID(),
      agency.orgId,
      contactId,
      client.id,
    ]);
  }
  return { clientId: client.id, quoteId: deal.quoteId, title, firstName: client.firstName };
}

async function saveSettings(page: Page, email: string, input: { body: string; signOffWithAgentName: boolean; linkDays: number }): Promise<void> {
  await expectLoginOk(page.request, email);
  await dataOf(await page.request.put(API.quoteMessage, { data: input }));
}

/** What the Share dialog does: send, then stamp the quote as sent (that is when the link's end date is written). */
async function sendQuote(page: Page, email: string, q: { clientId: string; quoteId: string }, channel: "sms" | "whatsapp") {
  await expectLoginOk(page.request, email);
  const sent = await dataOf<{ status: string }>(await page.request.post(SEND, { data: { clientId: q.clientId, quoteId: q.quoteId, purpose: "quote_link", channel } }));
  await dataOf(await page.request.patch(`/api/v2/quote-share/${q.quoteId}/sent`, { data: { sentVia: channel } }));
  return sent;
}

const tokenFrom = (text: string): string => /\/view-quote\/([A-Za-z0-9]+)/.exec(text)?.[1] ?? "";

test.describe("the Quote link message tab", () => {
  test("shows the built-in message, 7 days and no sign-off until something is saved", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "quote");
    await expect(messageBox(page)).toHaveValue("Hi {First name}, your quote is ready - tap to view it: {Quote link}");
    await expect(page.getByTestId("input-quote-days")).toHaveValue("7");
    await expect(page.getByTestId("quote-setting-sign-off").getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(save(page)).toBeDisabled();
    // The preview ends with the agency name, as a real message does.
    await expect(page.getByTestId("quote-preview")).toContainText("Hi Sarah");
    await expect(page.getByTestId("quote-whatsapp-note")).toContainText("24 hours");
    expect(await queryRows(`select 1 from org_message_settings where org_id = $1`, [agency.orgId])).toHaveLength(0);
  });

  test("saving a custom text, sign-off and days stores them and survives a reload", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "quote");
    await messageBox(page).fill("Dear {First name}, your quote is here: {Quote link}");
    await expect(save(page)).toBeEnabled();
    await expect(page.getByTestId("quote-unsaved")).toBeVisible();
    await page.getByTestId("quote-setting-sign-off").getByRole("switch").click();
    await page.getByTestId("input-quote-days").fill("30");
    await save(page).click();
    await expect(page.getByTestId("quote-saved")).toBeVisible();

    const saved = await dataOf<{ body: string; isDefault: boolean; signOffWithAgentName: boolean; linkDays: number }>(await page.request.get(API.quoteMessage));
    expect(saved).toMatchObject({ body: "Dear {{first_name}}, your quote is here: {{quote_link}}", isDefault: false, signOffWithAgentName: true, linkDays: 30 });
    await page.reload();
    await expect(messageBox(page)).toHaveValue("Dear {First name}, your quote is here: {Quote link}", { timeout: 60_000 });
    await expect(page.getByTestId("input-quote-days")).toHaveValue("30");
    await expect(page.getByTestId("quote-setting-sign-off").getByRole("switch")).toHaveAttribute("aria-checked", "true");
  });

  test("refuses a message with no link, days 0 and 91, and characters a text message cannot carry (screen and server)", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "quote");

    await messageBox(page).fill("Hi {First name}, your quote is ready");
    await expect(page.getByTestId("quote-message-error")).toContainText("must include the quote link");
    await expect(save(page)).toBeDisabled();
    await messageBox(page).fill("Hi {First name}, your quote is ready: {Quote link} ✈");
    await expect(page.getByTestId("quote-message-error")).toContainText("can't carry");
    await expect(save(page)).toBeDisabled();
    await messageBox(page).fill("Hi {First name}, here {Quote link}");
    await expect(page.getByTestId("quote-message-error")).toHaveCount(0);

    for (const days of ["0", "91", "abc", ""]) {
      await page.getByTestId("input-quote-days").fill(days);
      await expect(page.getByTestId("quote-days-error"), `days "${days}"`).toContainText("Enter a number of days from 1 to 90");
      await expect(save(page)).toBeDisabled();
    }
    await page.getByTestId("input-quote-days").fill("90");
    await expect(page.getByTestId("quote-days-error")).toHaveCount(0);
    await expect(save(page)).toBeEnabled();

    // The server says the same if the screen is bypassed, and keeps nothing.
    const bad: Record<string, unknown>[] = [
      { body: "Hi {{first_name}}", signOffWithAgentName: false, linkDays: 7 },
      { body: "Hi {{quote_link}} ✈", signOffWithAgentName: false, linkDays: 7 },
      { body: "Hi {{quote_link}}", signOffWithAgentName: false, linkDays: 0 },
      { body: "Hi {{quote_link}}", signOffWithAgentName: false, linkDays: 91 },
      { body: "Hi {{quote_link}} {{balance_due}}", signOffWithAgentName: false, linkDays: 7 },
      { body: "x".repeat(481) + "{{quote_link}}", signOffWithAgentName: false, linkDays: 7 },
    ];
    for (const data of bad) {
      expect((await page.request.put(API.quoteMessage, { data })).status(), JSON.stringify(data).slice(0, 80)).toBe(400);
    }
    expect(await queryRows(`select 1 from org_message_settings where org_id = $1`, [agency.orgId])).toHaveLength(0);
  });
});

test.describe("what a real quote send produces", () => {
  test("with nothing saved the send is exactly the built-in message (SMS), and the link never ends", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveQuoteTemplate(agency.orgId);
    const q = await quoteFor(page, agency);
    await sendQuote(page, agency.agentEmail, q, "sms");
    const [sms] = await fakeProviders.sms();
    expect(sms.message).toMatch(new RegExp(`^Hi ${q.firstName}, your quote is ready - tap to view it: http\\S+/view-quote/\\w+ - ${agency.orgName}$`));
    expect(await queryRows(`select 1 from quote_link_expiry where quote_id = $1`, [q.quoteId])).toHaveLength(0);
  });

  test("a saved custom text with sign-off changes the SMS and the in-window WhatsApp text, while the closed-window send still uses the template", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveQuoteTemplate(agency.orgId);
    await saveSettings(page, agency.adminEmail, { body: "Dear {{first_name}}, your quote is here: {{quote_link}}", signOffWithAgentName: true, linkDays: 14 });

    const open = await quoteFor(page, agency, { linkToOpenWindow: true });
    await sendQuote(page, agency.agentEmail, open, "sms");
    const [sms] = await fakeProviders.sms();
    expect(sms.message).toMatch(new RegExp(`^Dear ${open.firstName}, your quote is here: http\\S+/view-quote/\\w+ - Ann, ${agency.orgName}$`));

    // Inside the 24 hour window WhatsApp carries the same wording as plain text, and no template is used.
    await fakeProviders.reset();
    await fakeProviders.armConnexa();
    const open2 = await quoteFor(page, agency, { linkToOpenWindow: true });
    await sendQuote(page, agency.agentEmail, open2, "whatsapp");
    const texts = await fakeProviders.textMessages();
    expect(texts).toHaveLength(1);
    expect((texts[0] as { text: string }).text).toMatch(new RegExp(`^Dear ${open2.firstName}, your quote is here: http\\S+/view-quote/\\w+ - Ann, ${agency.orgName}$`));
    expect(await fakeProviders.templateSends()).toHaveLength(0);

    // A client whose window is closed (never messaged the number) still gets the approved template, not the custom text.
    await fakeProviders.reset();
    await fakeProviders.armConnexa();
    const closed = await quoteFor(page, agency);
    await sendQuote(page, agency.agentEmail, closed, "whatsapp");
    const sends = await fakeProviders.templateSends();
    expect(sends).toHaveLength(1);
    expect(sends[0].templateName).toBe("portal_ready_msg");
    expect(sends[0].body.variable_values?.["2"]).toContain("/view-quote/");
    expect(await fakeProviders.textMessages()).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);
  });

  test("a linked contact with another number: the quote goes to the profile number and the client is re-linked to it", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveQuoteTemplate(agency.orgId);
    const q = await quoteFor(page, agency, { linkToOpenWindow: true, linkedNumber: "07911123456" });
    const sent = await sendQuote(page, agency.agentEmail, q, "whatsapp");
    expect(sent.status).toBe("sent");
    const sends = await fakeProviders.templateSends();
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toMatchObject({ whatsapp_id: "447700900123" });
    expect(await fakeProviders.textMessages()).toHaveLength(0);
    const links = await queryRows<{ sendseven_contact_id: string }>(`select sendseven_contact_id from sendseven_contact_links where client_id = $1`, [q.clientId]);
    expect(links).toHaveLength(1);
    expect(links[0].sendseven_contact_id).toMatch(/^contact-of-fake-conv-/);
  });

  test("the sign-off switch off sends the agency name alone", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveSettings(page, agency.adminEmail, { body: "Hello {{first_name}} {{quote_link}}", signOffWithAgentName: false, linkDays: 7 });
    const q = await quoteFor(page, agency);
    await sendQuote(page, agency.agentEmail, q, "sms");
    const [sms] = await fakeProviders.sms();
    expect(sms.message).toMatch(new RegExp(`^Hello ${q.firstName} http\\S+/view-quote/\\w+ - ${agency.orgName}$`));
    expect(sms.message).not.toContain("Ann,");
  });

  test("the Share dialog's preview text (render endpoint) is the text that is sent", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveSettings(page, agency.adminEmail, { body: "Hi {{first_name}}, valid until {{quote_valid_until}}: {{quote_link}}", signOffWithAgentName: true, linkDays: 10 });
    const q = await quoteFor(page, agency);
    await expectLoginOk(page.request, agency.agentEmail);
    const shown = await dataOf<{ text: string; quoteUrl: string }>(await page.request.get(`${API.quoteMessage}/render?quoteId=${q.quoteId}&clientId=${q.clientId}`));
    await sendQuote(page, agency.agentEmail, q, "sms");
    const [sms] = await fakeProviders.sms();
    expect(sms.message).toBe(shown.text);
    expect(shown.text).not.toContain("{{");
    expect(shown.text).toMatch(/valid until \d{1,2} \w+ \d{4}:/);
  });
});

test.describe("test send", () => {
  test("goes by text to the caller's own mobile number only, and says so", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await saveSettings(page, agency.adminEmail, { body: "Dear {{first_name}}, {{quote_link}}", signOffWithAgentName: true, linkDays: 7 });
    await openMessages(page, agency.adminEmail, "quote");
    await expect(page.getByTestId("button-quote-test")).toBeEnabled();
    await page.getByTestId("button-quote-test").click();
    await expect(page.getByTestId("quote-test-sent")).toContainText("ending 0123");
    const sms = await fakeProviders.sms();
    expect(sms).toHaveLength(1);
    expect(sms[0].to).toBe("447700900123");
    expect(sms[0].message).toMatch(/^Test: Dear Olive, http\S+ - Olive, /);
    // A second press inside a minute is refused, not sent twice.
    await page.getByTestId("button-quote-test").click();
    await expect(page.getByTestId("quote-error")).toContainText("Wait a minute");
    expect(await fakeProviders.sms()).toHaveLength(1);
    // The server takes no recipient from the request.
    const res = await page.request.post(`${API.quoteMessage}/test`, { data: { to: "07700900999" } });
    expect(res.status()).toBe(400);
    expect(await fakeProviders.sms()).toHaveLength(1);
  });

  test("with no mobile number on the profile it shows a plain sentence and sends nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await queryRows(`update "user" set "phoneNumber" = '' where id = $1`, [agency.adminId]);
    await openMessages(page, agency.adminEmail, "quote");
    await page.getByTestId("button-quote-test").click();
    await expect(page.getByTestId("quote-test-not-sent")).toContainText("no mobile number saved on your profile");
    expect(await providerCallCount(), "messages sent to a provider").toBe(0);
  });

  test("is blocked while there are unsaved changes, with the reason on the button", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "quote");
    await messageBox(page).fill("Changed {Quote link}");
    await expect(page.getByTestId("button-quote-test")).toBeDisabled();
    await expect(page.getByTestId("button-quote-test")).toHaveAttribute("title", /Save your changes first/);
    expect(await providerCallCount(), "messages sent to a provider").toBe(0);
  });
});

test.describe("link lifetime", () => {
  test("after settings are saved a sent quote's link opens, and once its end date has passed it shows 'This link has ended' with the agency's contact and no quote", async ({ page, browser, baseURL }) => {
    const agency = await seedMessagesAgency();
    await queryRows(`update organization set settings = coalesce(settings, '{}'::jsonb) || '{"profile":{"phone":"0191 000 1234"}}'::jsonb where id = $1`, [agency.orgId]);
    await saveSettings(page, agency.adminEmail, { body: "Hi {{first_name}} {{quote_link}}", signOffWithAgentName: false, linkDays: 2 });
    const q = await quoteFor(page, agency);
    await sendQuote(page, agency.agentEmail, q, "sms");
    const token = tokenFrom((await fakeProviders.sms())[0].message);
    expect(token.length).toBeGreaterThan(8);

    // The end date was written when the quote was sent: about two days away.
    const [row] = await queryRows<{ days: number }>(`select extract(epoch from (valid_until - now())) / 86400 as days from quote_link_expiry where quote_id = $1`, [q.quoteId]);
    expect(Number(row.days)).toBeGreaterThan(1.9);
    expect(Number(row.days)).toBeLessThan(2.1);

    const visitor = await browser.newContext({ baseURL, extraHTTPHeaders: { "X-Forwarded-For": "10.88.1.1" } });
    const anon = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { "X-Forwarded-For": "10.88.1.2" } });
    try {
      // Within the window it opens and shows the quote.
      expect((await anon.get(`/api/public/quote/${token}`)).status()).toBe(200);
      const open = await visitor.newPage();
      await open.goto(`/view-quote/${token}`);
      await expect(open.getByText(q.title).first()).toBeVisible({ timeout: 90_000 });
      await expect(open.getByTestId("blocked-quote-ended")).toHaveCount(0);

      // Its end date passes.
      await queryRows(`update quote_link_expiry set valid_until = now() - interval '1 day' where quote_id = $1`, [q.quoteId]);
      const ended = await anon.get(`/api/public/quote/${token}`);
      expect(ended.status()).toBe(410);
      const raw = await ended.text();
      expect(raw).toContain("ENDED");
      expect(raw).not.toContain(q.title);
      expect(raw).not.toContain("totalPrice");
      const gone = await visitor.newPage();
      await gone.goto(`/view-quote/${token}`);
      await expect(gone.getByTestId("text-blocked-title")).toHaveText("This link has ended", { timeout: 90_000 });
      await expect(gone.getByTestId("text-blocked-agency")).toHaveText(agency.orgName);
      await expect(gone.getByTestId("link-blocked-phone")).toBeVisible();
      await expect(gone.getByText(q.title)).toHaveCount(0);
    } finally {
      await anon.dispose();
      await visitor.close();
    }
  });

  test("a quote sent before the agency saved any settings never ends, even after settings are saved", async ({ page, baseURL }) => {
    const agency = await seedMessagesAgency();
    const q = await quoteFor(page, agency);
    await sendQuote(page, agency.agentEmail, q, "sms");
    const token = tokenFrom((await fakeProviders.sms())[0].message);
    await saveSettings(page, agency.adminEmail, { body: "Hi {{first_name}} {{quote_link}}", signOffWithAgentName: false, linkDays: 1 });
    expect(await queryRows(`select 1 from quote_link_expiry where quote_id = $1`, [q.quoteId])).toHaveLength(0);
    // Sending it again after the settings exist does not give the old link an end date either.
    await expectLoginOk(page.request, agency.agentEmail);
    await dataOf(await page.request.patch(`/api/v2/quote-share/${q.quoteId}/sent`, { data: { sentVia: "link" } }));
    expect(await queryRows(`select 1 from quote_link_expiry where quote_id = $1`, [q.quoteId])).toHaveLength(0);
    const anon = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { "X-Forwarded-For": "10.88.2.1" } });
    try {
      expect((await anon.get(`/api/public/quote/${token}`)).status()).toBe(200);
    } finally {
      await anon.dispose();
    }
  });
});
