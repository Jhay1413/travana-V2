import "../helpers/test-db-env";
import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { FAKE_WHATSAPP_CHANNEL, fakeProviders, type FakeChannel, type FakeHealthEntry } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { disconnectAll, setStoredChannel } from "../helpers/messaging";
import { API, CHANNEL_ID, apiApprovedTemplate, seedMessagesAgency, uniqueTemplateName, type MessagesAgency } from "../helpers/messages";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { queryRows } from "../helpers/seed";

/**
 * The Integrations page (/agency/integrations): hero tiles, Needs attention, the channel cards with search and the status control, the
 * detail panel in each state, connecting by SendSeven's hosted page (a connect link, never typed keys), the inline disconnect, "What it
 * does" with the real automatic-message states, "Send a test", Recent activity, and who may see any of it.
 *
 * SendSeven is the loopback fake (helpers/fake-providers.ts): its channels, types and health are set per test, a connect link is
 * about:blank#..., and nothing leaves this machine. The file reconfigures the one fake, so it runs in the serial lane.
 */

const ALL_TYPES = ["whatsapp", "messenger", "instagram", "telegram"];
/** A time this many days ago, so a "connected" line is always inside (or outside) the 30 days the list keeps. */
const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
const WA: FakeChannel = { ...FAKE_WHATSAPP_CHANNEL, phone_number_formatted: "+44 7700 900123", created_at: daysAgo(12) };
const IG: FakeChannel = { id: "ig-1", channel_type: "instagram", name: "Tina IG", is_active: true, is_verified: true, identifier: "@tinatravel", created_at: daysAgo(11) };
const IG_LOST: FakeHealthEntry = { id: "ig-1", name: "Tina IG", channel_type: "instagram", connection_status: "disconnected", last_error: "token_invalidated", last_error_at: "2026-12-10T09:00:00Z" };
const TG_UNFINISHED: FakeChannel = { id: "tg-1", channel_type: "telegram", name: "Tina Bot", is_active: true, is_verified: false, activation_status: "AVAILABLE", created_at: daysAgo(10) };

test.beforeEach(async () => {
  test.setTimeout(180_000);
  await fakeProviders.reset();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

/** WhatsApp connected, Instagram needing a reconnect, Messenger and Telegram not connected. */
const mixedScene = () => fakeProviders.configure({ channels: [WA, IG], channelTypes: ALL_TYPES, health: [IG_LOST] });
/** Everything healthy: just the WhatsApp number. */
const cleanScene = () => fakeProviders.configure({ channels: [WA], channelTypes: ALL_TYPES, health: [] });

async function openPage(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.goto("/agency/integrations");
  await expect(page.getByTestId("integrations-detail")).toBeVisible({ timeout: 90_000 });
}

const tile = (page: Page, id: string) => page.getByTestId(`tile-value-${id}`);
const sub = (page: Page, id: string) => page.getByTestId(`tile-sub-${id}`);
const pill = (page: Page, type: string) => page.getByTestId(`pill-channel-${type}`);
const detail = (page: Page) => page.getByTestId("integrations-detail");

async function tokenCalls() {
  return (await fakeProviders.calls()).filter((c) => c.method === "POST" && c.path === "/channel-connect-tokens");
}
const events = (orgId: string) =>
  queryRows<{ event: string; channel_id: string | null; channel_name: string | null; channel_type: string; actor_id: string | null }>(
    `select event, channel_id, channel_name, channel_type, actor_id from channel_events where org_id = $1 order by created_at`,
    [orgId],
  );
const logRow = (orgId: string, purpose: string, status: string, over: { triggerSource?: string | null; ago?: string; reason?: string | null; channel?: string } = {}) =>
  queryRows(
    `insert into customer_message_log (org_id, purpose, channel, status, reason, trigger_source, created_at) values ($1, $2, $6, $3, $7, $4, now() - $5::interval)`,
    [orgId, purpose, status, over.triggerSource ?? null, over.ago ?? "0 seconds", over.channel ?? "whatsapp", over.reason ?? null],
  );

test.describe("the page", () => {
  test("hero tiles, Needs attention and the channel cards for WhatsApp connected, Instagram needing a reconnect and Messenger not connected", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);

    await expect(page.getByTestId("integrations-hero")).toBeVisible();
    await expect(page.getByTestId("text-integrations-title")).toHaveText("Talk to clients wherever they message you");
    await expect(page.getByTestId("integrations-hero")).toContainText("Connect WhatsApp, Facebook Messenger, Instagram and Telegram. Every message lands in Travana against the right client.");
    await expect(page.getByTestId("card-channel-whatsapp")).toContainText("Chat with clients on WhatsApp and send automatic reminders. Every chat is saved against the client.");
    await expect(page.getByTestId("card-channel-instagram")).toContainText("Reply to Instagram direct messages from Travana.");
    await expect(tile(page, "connected")).toHaveText("1 of 4");
    await expect(sub(page, "connected")).toHaveText("Facebook Messenger, Telegram not connected");
    await expect(tile(page, "attention")).toHaveText("1");
    await expect(sub(page, "attention")).toHaveText("Instagram");
    await expect(tile(page, "accounts")).toHaveText("1");
    await expect(sub(page, "accounts")).toHaveText("Across every channel");
    await expect(tile(page, "auto-sent")).toHaveText("0");
    await expect(sub(page, "auto-sent")).toHaveText("Sent by Travana");

    // One Needs attention row for the broken ACCOUNT, with the day it lost access.
    const row = page.getByTestId("row-attention-ig-1");
    await expect(page.getByTestId("integrations-attention")).toBeVisible();
    await expect(row).toContainText("Instagram");
    await expect(row).toContainText("Tina IG");
    await expect(row).toContainText("Lost access on Thu 10 Dec");
    await expect(page.getByTestId("button-attention-fix-ig-1")).toHaveText("Reconnect");

    await expect(pill(page, "whatsapp")).toHaveText("Connected");
    await expect(pill(page, "instagram")).toHaveText("Not working");
    await expect(pill(page, "messenger")).toHaveText("Not connected");
    await expect(pill(page, "telegram")).toHaveText("Not connected");
    await expect(page.getByTestId("meta-channel-whatsapp")).toHaveText("+44 7700 900123");
    await expect(page.getByTestId("button-open-whatsapp")).toHaveText("Manage");
    await expect(page.getByTestId("button-open-messenger")).toHaveText("Connect");
    // The first channel needing attention is selected by default.
    await expect(page.getByTestId("card-channel-instagram")).toHaveAttribute("data-selected", "true");
    await expect(detail(page)).toHaveAttribute("data-type", "instagram");
    await expect(page.getByTestId("pill-detail-status")).toHaveText("Not working");

    // Not on this page: live chat, browser alerts and the website snippet.
    for (const gone of ["Live chat", "Browser push", "Add to your website"]) await expect(page.getByText(gone), gone).toHaveCount(0);
  });

  test("setup that was never finished reads Check and Finish setup, and counts as needing attention", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await fakeProviders.configure({ channels: [WA, TG_UNFINISHED], channelTypes: ALL_TYPES, health: [] });
    await openPage(page, agency.adminEmail);
    await expect(pill(page, "telegram")).toHaveText("Check");
    await expect(page.getByTestId("row-attention-tg-1")).toContainText("Setup isn't finished");
    await expect(page.getByTestId("button-attention-fix-tg-1")).toHaveText("Finish setup");
    await expect(sub(page, "attention")).toHaveText("Telegram");
    await expect(detail(page)).toHaveAttribute("data-type", "telegram");
    await expect(page.getByTestId("detail-problem")).toContainText("Setup isn't finished");
    await expect(page.getByTestId("button-fix-telegram")).toHaveText("Finish setup");
  });

  test("Telegram is offered only when SendSeven lists it, and an agency with nothing wrong has no Needs attention card", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await fakeProviders.configure({ channels: [WA], channelTypes: ["whatsapp", "messenger", "instagram"], health: [] });
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("card-channel-telegram")).toHaveCount(0);
    await expect(page.getByTestId("card-channel-messenger")).toBeVisible();
    await expect(tile(page, "connected")).toHaveText("1 of 3");
    await expect(page.getByTestId("integrations-attention")).toHaveCount(0);
    await expect(sub(page, "attention")).toHaveText("Everything is working");
    await expect(tile(page, "attention")).toHaveText("0");
    await expect(detail(page)).toHaveAttribute("data-type", "whatsapp");
    await expect(page.getByTestId("integrations-hero")).toContainText("Connect WhatsApp, Facebook Messenger and Instagram.");
  });

  test("a type the agency can no longer connect: with accounts it keeps its accounts and Disconnect only; an inactive-only type reads Inactive", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const IG_OFF: FakeChannel = { ...IG, is_active: false };
    // Telegram is not offered any more but has a (broken) account; Messenger is not offered and has none; Instagram is inactive.
    await fakeProviders.configure({ channels: [WA, IG_OFF, { ...TG_UNFINISHED }], channelTypes: ["whatsapp", "instagram"], health: [] });
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("card-channel-messenger")).toHaveCount(0);
    await expect(page.getByTestId("card-channel-telegram")).toBeVisible();
    await expect(page.getByTestId("button-open-telegram")).toHaveText("Manage");
    // The broken Telegram account has no Finish setup / Reconnect anywhere, but can still be disconnected.
    await expect(page.getByTestId("button-attention-fix-tg-1")).toHaveCount(0);
    await expect(page.getByTestId("row-attention-tg-1")).toContainText("This channel can't be connected here any more.");
    await expect(detail(page)).toHaveAttribute("data-type", "telegram");
    await expect(page.getByTestId("button-fix-telegram")).toHaveCount(0);
    await expect(page.getByTestId("button-reconnect-tg-1")).toHaveCount(0);
    await expect(page.getByTestId("button-connect-telegram")).toHaveCount(0);
    await expect(page.getByTestId("button-delegate-telegram")).toHaveCount(0);
    await expect(page.getByTestId("button-disconnect-tg-1")).toBeVisible();
    // An offered type keeps all of them.
    await page.getByTestId("button-open-whatsapp").click();
    await expect(page.getByTestId("button-connect-whatsapp")).toBeVisible();
    await expect(page.getByTestId("button-delegate-whatsapp")).toBeVisible();

    // Instagram: every account inactive.
    await expect(pill(page, "instagram")).toHaveText("Inactive");
    await expect(page.getByTestId("button-open-instagram")).toHaveText("Manage");
    await page.getByTestId("button-open-instagram").click();
    await expect(page.getByTestId("channel-row-ig-1")).toContainText("Inactive");
    await expect(sub(page, "connected")).toContainText("Instagram inactive");
    await page.getByTestId("seg-integrations-off").click();
    await expect(page.getByTestId("card-channel-instagram")).toBeVisible();
    await expect(page.getByTestId("card-channel-whatsapp")).toHaveCount(0);
  });

  test("search and the status control filter the cards", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);
    const cards = page.locator('[data-testid^="card-channel-"]');
    await expect(cards).toHaveCount(4);

    await page.getByTestId("input-integrations-search").fill("face");
    await expect(cards).toHaveCount(1);
    await expect(page.getByTestId("card-channel-messenger")).toBeVisible();
    await page.getByTestId("input-integrations-search").fill("zzzz");
    await expect(page.getByText("Nothing matches. Try another search.")).toBeVisible();
    await expect(cards).toHaveCount(0);
    await page.getByTestId("input-integrations-search").fill("");

    await page.getByTestId("seg-integrations-on").click();
    await expect(cards).toHaveCount(2);
    await expect(page.getByTestId("card-channel-whatsapp")).toBeVisible();
    await expect(page.getByTestId("card-channel-instagram")).toBeVisible();
    await page.getByTestId("seg-integrations-off").click();
    await expect(cards).toHaveCount(2);
    await expect(page.getByTestId("card-channel-messenger")).toBeVisible();
    await expect(page.getByTestId("card-channel-telegram")).toBeVisible();
    await page.getByTestId("seg-integrations-all").click();
    await expect(cards).toHaveCount(4);
  });

  test("choosing a card shows the right panel: not connected, a problem, or connected", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);

    await page.getByTestId("button-open-messenger").click();
    await expect(page.getByTestId("card-channel-messenger")).toHaveAttribute("data-selected", "true");
    await expect(page.getByTestId("pill-detail-status")).toHaveText("Not connected");
    const off = page.getByTestId("detail-not-connected-messenger");
    await expect(off).toContainText("You'll finish connecting on a secure page in a new window and pick the account to connect. Travana never sees your password.");
    await page.getByTestId("button-open-telegram").click();
    await expect(page.getByTestId("detail-not-connected-telegram")).toContainText("You'll finish connecting on a secure page in a new window. Travana never sees your bot token.");
    await page.getByTestId("button-open-messenger").click();
    await expect(off).toContainText("Travana will be able to:");
    await expect(off).toContainText("Two-way chats");
    await expect(off).toContainText("Messages from your Facebook page");
    await expect(off).not.toContainText("Send quote links");
    await expect(page.getByTestId("button-connect-messenger")).toHaveText("Connect");
    await expect(page.getByTestId("button-delegate-messenger")).toBeVisible();
    // Connecting is only ever through SendSeven's hosted page: no typed IDs, tokens or keys.
    await expect(detail(page).locator("input")).toHaveCount(0);

    await page.getByTestId("button-open-instagram").click();
    await expect(page.getByTestId("detail-problem")).toContainText("Lost access on Thu 10 Dec");
    await expect(page.getByTestId("button-fix-instagram")).toHaveText("Reconnect");
    await expect(page.getByTestId("channel-row-ig-1")).toContainText("Tina IG");
    await expect(page.getByTestId("channel-row-ig-1")).toContainText("Not working");
    await expect(page.getByTestId("button-reconnect-ig-1")).toBeVisible();
    await expect(page.getByTestId("button-disconnect-ig-1")).toBeVisible();

    await page.getByTestId("button-open-whatsapp").click();
    await expect(page.getByTestId("pill-detail-status")).toHaveText("Connected");
    await expect(page.getByTestId(`channel-row-${CHANNEL_ID}`)).toContainText("E2E WhatsApp");
    await expect(page.getByTestId(`channel-row-${CHANNEL_ID}`)).toContainText("+44 7700 900123");
    await expect(page.getByTestId("integrations-what-it-does")).toBeVisible();
    await expect(page.getByTestId("button-connect-whatsapp")).toHaveText("Connect another");
    await expect(page.getByTestId("detail-problem")).toHaveCount(0);
  });

  test("one channel type can have several accounts, each listed with its own status", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const second: FakeChannel = { id: "wa-2", channel_type: "whatsapp", name: "Second line", is_active: true, is_verified: true, phone_number_formatted: "+44 7700 900999", created_at: daysAgo(9) };
    await fakeProviders.configure({
      channels: [WA, second],
      channelTypes: ALL_TYPES,
      health: [{ id: "wa-2", name: "Second line", channel_type: "whatsapp", connection_status: "disconnected", last_error: "token_invalidated", last_error_at: null }],
    });
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("meta-channel-whatsapp")).toHaveText("2 accounts");
    await expect(page.getByTestId(`channel-row-${CHANNEL_ID}`)).toContainText("Connected");
    await expect(page.getByTestId("channel-row-wa-2")).toContainText("Not working");
    await expect(page.getByTestId("button-reconnect-wa-2")).toBeVisible();
    await expect(page.getByTestId(`button-reconnect-${CHANNEL_ID}`)).toHaveCount(0);
    await expect(page.getByTestId("row-attention-wa-2")).toContainText("Lost access");
    await expect(tile(page, "accounts")).toHaveText("1");
  });
});

test.describe("connecting", () => {
  test("Reconnect on the Needs attention row makes a connect link for that type, notes who started it, and never sends the reconnect marker to SendSeven", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);
    const before = (await tokenCalls()).length;
    await page.getByTestId("button-attention-fix-ig-1").click();

    await expect(page.getByTestId("integrations-link-panel")).toBeVisible();
    await expect(page.getByTestId("integrations-link-url")).toContainText("fake-connect");
    await expect(page).toHaveURL(/\/agency\/integrations$/);
    await expect(detail(page)).toHaveAttribute("data-type", "instagram");
    const calls = await tokenCalls();
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)?.body).toMatchObject({ allowed_channel_types: ["instagram"] });
    expect(calls.at(-1)?.body).not.toHaveProperty("reconnectOf");

    await expect.poll(async () => (await events(agency.orgId)).map((e) => e.event)).toEqual(["reconnect_started"]);
    expect(await events(agency.orgId)).toMatchObject([{ channel_id: "ig-1", channel_name: "Tina IG", channel_type: "instagram", actor_id: agency.adminId }]);
    await expect(page.getByTestId("integrations-activity")).toContainText("reconnect started by Olive Owner", { timeout: 20_000 });
    await expect(page.getByTestId("integrations-activity")).toContainText("Tina IG lost access");
    await expect(page.getByTestId("integrations-activity")).toContainText("connected: E2E WhatsApp");
  });

  test("Finish setup and the account's own Reconnect button do the same", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await fakeProviders.configure({ channels: [WA, TG_UNFINISHED], channelTypes: ALL_TYPES, health: [] });
    await openPage(page, agency.adminEmail);
    await page.getByTestId("button-reconnect-tg-1").click();
    await expect(page.getByTestId("integrations-link-panel")).toBeVisible();
    expect((await tokenCalls()).at(-1)?.body).toMatchObject({ allowed_channel_types: ["telegram"] });
    await expect.poll(async () => (await events(agency.orgId)).map((e) => `${e.event}:${e.channel_id}`)).toEqual(["reconnect_started:tg-1"]);
  });

  test("Connect on a channel with no account makes a link (no navigation to SendSeven) and notes nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);
    await page.getByTestId("button-open-messenger").click();
    await page.getByTestId("button-connect-messenger").click();
    await expect(page.getByTestId("integrations-link-panel")).toBeVisible();
    await expect(page.getByTestId("integrations-link-url")).toContainText("fake-connect");
    await expect(page.getByTestId("button-copy-link")).toBeVisible();
    await expect(page.getByTestId("button-open-link")).toBeVisible();
    await expect(page).toHaveURL(/\/agency\/integrations$/);
    expect((await tokenCalls()).at(-1)?.body).toMatchObject({ allowed_channel_types: ["messenger"] });
    expect(await events(agency.orgId)).toEqual([]);
    // The link belongs to Messenger: it is not shown while another channel is open.
    await page.getByTestId("button-open-whatsapp").click();
    await expect(page.getByTestId("integrations-link-panel")).toHaveCount(0);
  });

  test("the email-a-colleague dialog checks the address before it sends", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);
    await page.getByTestId("button-open-messenger").click();
    await page.getByTestId("button-delegate-messenger").click();
    const dialog = page.getByTestId("dialog-delegate-connect");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("button-send-delegate")).toBeDisabled();
    await page.getByTestId("input-delegate-email").fill("not-an-email");
    await expect(page.getByTestId("button-send-delegate")).toBeDisabled();
    await page.getByTestId("input-delegate-email").fill("colleague@example.com");
    await expect(page.getByTestId("button-send-delegate")).toBeEnabled();
    await page.getByTestId("button-send-delegate").click();
    await expect(dialog).toHaveCount(0);
    const sent = (await fakeProviders.calls()).filter((c) => c.path === "/channel-connect-tokens/delegate");
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ email: "colleague@example.com", channel_types: ["messenger"] });
  });
});

test.describe("disconnecting", () => {
  test("Disconnect asks inline first, Keep it changes nothing, Yes removes the account, says so and logs who did it", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await cleanScene();
    await openPage(page, agency.adminEmail);
    await page.getByTestId(`button-disconnect-${CHANNEL_ID}`).click();
    await expect(page.getByText("Stop messages from E2E WhatsApp?")).toBeVisible();
    await page.getByTestId("button-cancel-disconnect").click();
    await expect(page.getByTestId("button-confirm-disconnect")).toHaveCount(0);
    await expect(page.getByTestId(`channel-row-${CHANNEL_ID}`)).toBeVisible();
    expect((await fakeProviders.calls()).filter((c) => c.method === "DELETE")).toHaveLength(0);

    await page.getByTestId(`button-disconnect-${CHANNEL_ID}`).click();
    await page.getByTestId("button-confirm-disconnect").click();
    await expect(page.getByTestId("text-integrations-status")).toHaveText("E2E WhatsApp disconnected.");
    await expect(page.getByTestId(`channel-row-${CHANNEL_ID}`)).toHaveCount(0);
    await expect(pill(page, "whatsapp")).toHaveText("Not connected");
    await expect(page.getByTestId("meta-channel-whatsapp")).toHaveText("");
    await expect(tile(page, "connected")).toHaveText("0 of 4");
    expect((await fakeProviders.calls()).filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual([`/channels/${CHANNEL_ID}`]);
    await expect(page.getByTestId("integrations-activity")).toContainText("E2E WhatsApp was disconnected by Olive Owner", { timeout: 20_000 });
    expect(await events(agency.orgId)).toMatchObject([{ event: "disconnected", channel_id: CHANNEL_ID, channel_name: "E2E WhatsApp", channel_type: "whatsapp", actor_id: agency.adminId }]);
  });
});

test.describe("What it does and Send a test", () => {
  /** An approved template written through the app, chosen for the booking confirmation, which is then switched on. */
  async function switchedOnAgency(page: Page): Promise<{ agency: MessagesAgency; templateName: string }> {
    const agency = await seedMessagesAgency();
    await cleanScene();
    await expectLoginOk(page.request, agency.adminEmail);
    const templateName = uniqueTemplateName("integ");
    await apiApprovedTemplate(page.request, templateName, "Hi {{1}}, your trip to {{2}} is on. Thank you", ["first_name", "destination"]);
    const language = (await fakeProviders.templates()).find((t) => t.name === templateName)?.language ?? "en";
    await dataOf(await page.request.put(`${API.autoMessages}/booking_confirmation`, { data: { template: { name: templateName, channelId: CHANNEL_ID, language } } }));
    await dataOf(await page.request.put(`${API.autoMessages}/booking_confirmation/switch`, { data: { on: true } }));
    return { agency, templateName };
  }

  test("WhatsApp lists each automatic message with its real On / Off state, and the link opens the Messages page", async ({ page }) => {
    const { agency } = await switchedOnAgency(page);
    await openPage(page, agency.adminEmail);
    const does = page.getByTestId("integrations-what-it-does");
    await expect(does).toContainText("What it does");
    await expect(page.getByTestId("does-note-booking_confirmation")).toHaveText("On");
    await expect(page.getByTestId("does-note-booking_confirmation")).toHaveAttribute("data-tone", "green");
    await expect(page.getByTestId("does-note-departure_reminder")).toHaveText("Off");
    await expect(does.getByText("Two-way chats")).toBeVisible();
    await expect(does.getByText("Send quote links")).toBeVisible();
    // No switches on this page: the list is read-only.
    await expect(detail(page).getByRole("switch")).toHaveCount(0);
    await expect(page.getByTestId("link-open-messages")).toHaveText("Change these on the Messages page");
    await page.getByTestId("link-open-messages").click();
    await expect(page).toHaveURL(/\/agency\/messages/);
    await expect(page.getByTestId("message-centre-page")).toBeVisible({ timeout: 60_000 });
  });

  test("Send a test sends the chosen message to the caller's own number through the fake, and shows the server's words", async ({ page }) => {
    const { agency } = await switchedOnAgency(page);
    await openPage(page, agency.adminEmail);
    const outboundBefore = readOutboundAttempts().length;
    await page.getByTestId("button-send-test").click();
    await expect(page.getByTestId("select-test-message")).toContainText("Booking confirmation");

    // No mobile number on the profile: the server says so and nothing is sent.
    await queryRows(`update "user" set "phoneNumber" = '' where id = $1`, [agency.adminId]);
    await page.getByTestId("button-send-test-confirm").click();
    await expect(page.getByTestId("text-send-test-result")).toContainText("no mobile number");
    expect(await fakeProviders.templateSends()).toHaveLength(0);

    await queryRows(`update "user" set "phoneNumber" = '07700900123' where id = $1`, [agency.adminId]);
    await page.getByTestId("button-send-test-confirm").click();
    await expect(page.getByTestId("text-send-test-result")).toHaveAttribute("data-tone", "ok");
    const sends = await fakeProviders.deliveredTemplateSends();
    expect(sends).toHaveLength(1);
    expect(sends[0].body.whatsapp_id).toBe("447700900123");
    expect(await fakeProviders.sms()).toEqual([]);
    // Nothing tried to reach a real provider, from the server or the browser.
    expect(readOutboundAttempts().length).toBe(outboundBefore);

    // The server's one-a-minute rule is shown in its own words.
    await page.getByTestId("button-send-test-confirm").click();
    await expect(page.getByTestId("text-send-test-result")).toContainText("Wait a minute");
    expect(await fakeProviders.deliveredTemplateSends()).toHaveLength(1);
  });

  test("with no approved template chosen it says where to pick one; by text message there is no Send a test", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await cleanScene();
    await openPage(page, agency.adminEmail);
    await page.getByTestId("button-send-test").click();
    await expect(page.getByTestId("text-no-test")).toHaveText("Pick an approved template on the Messages page to send a test.");
    await expect(page.getByTestId("select-test-message")).toHaveCount(0);
    await expect(page.getByTestId("does-note-booking_confirmation")).toHaveText("Off");

    await setStoredChannel(agency.orgId, "sms");
    await page.reload();
    await expect(page.getByTestId("integrations-what-it-does")).toContainText("Automatic messages are sent by text message, not WhatsApp");
    await expect(page.getByTestId("button-send-test")).toHaveCount(0);
  });

  test("Send a test is only on WhatsApp", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.adminEmail);
    await page.getByTestId("button-open-instagram").click();
    await expect(page.getByTestId("integrations-what-it-does")).toBeVisible();
    await expect(page.getByTestId("button-send-test")).toHaveCount(0);
    await expect(page.getByTestId("link-open-messages")).toHaveCount(0);
  });
});

test.describe("Recent activity and the hero count", () => {
  test("counts this week's automatic messages for this agency only, and groups them by day in the activity list", async ({ page }) => {
    const agency = await seedMessagesAgency();
    const other = await seedMessagesAgency();
    await cleanScene();
    await logRow(agency.orgId, "balance_reminder", "sent");
    await logRow(agency.orgId, "balance_reminder", "sent");
    await logRow(agency.orgId, "balance_reminder", "skipped", { reason: "send_failed" }); // a real failure
    await logRow(agency.orgId, "departure_reminder", "skipped", { reason: "held_quiet_hours" }); // held, not a failure
    await logRow(agency.orgId, "departure_reminder", "skipped", { reason: "opted_out" });
    await logRow(agency.orgId, "departure_reminder", "skipped", { reason: "no_phone" });
    await logRow(agency.orgId, "portal_ready", "skipped", { reason: "send_failed", channel: "unknown" }); // channel setting could not be read
    await logRow(agency.orgId, "booking_confirmation", "sent", { triggerSource: "staff.quote-link" }); // pressed by a person: not automatic
    await logRow(agency.orgId, "departure_reminder", "pending");
    await logRow(agency.orgId, "balance_reminder", "sent", { ago: "20 days" }); // outside the 14 days and the week
    await logRow(other.orgId, "balance_reminder", "sent");
    await logRow(other.orgId, "balance_reminder", "sent");
    await logRow(other.orgId, "balance_reminder", "sent");
    await openPage(page, agency.adminEmail);

    await expect(tile(page, "auto-sent")).toHaveText("2");
    const activity = page.getByTestId("integrations-activity");
    await expect(activity).toContainText("2 balance reminders sent");
    await expect(activity).toContainText("could not send 1 balance reminder");
    await expect(activity).not.toContainText("3 balance reminders");
    await expect(activity).not.toContainText("departure reminder");
    await expect(activity).not.toContainText("Customer Hub message");
    await expect(activity.locator('[data-testid^="row-activity-"]').filter({ hasText: "could not send" })).toHaveCount(1);
    await expect(activity.getByText("Done").first()).toBeVisible();
    await expect(activity.getByText("Failed").first()).toBeVisible();
  });

  test("shows at most seven rows, newest first, and 'Nothing yet.' when there is nothing", async ({ page }) => {
    const agency = await seedMessagesAgency({ connect: true });
    await fakeProviders.configure({ channels: [], channelTypes: ALL_TYPES, health: [] });
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("integrations-activity")).toContainText("Nothing yet.");

    const many = await seedMessagesAgency();
    await cleanScene();
    for (const purpose of ["balance_reminder", "departure_reminder", "booking_confirmation", "portal_ready", "portal_sign_in"]) {
      for (const status of ["sent", "skipped"]) await logRow(many.orgId, purpose, status, { reason: status === "skipped" ? "send_failed" : null });
    }
    await openPage(page, many.adminEmail);
    await expect(page.getByTestId("row-activity-6")).toBeVisible();
    await expect(page.getByTestId("row-activity-7")).toHaveCount(0);
  });
});

test.describe("Recent activity: loading, errors and old connections", () => {
  test("shows 'Activity could not be loaded.' with Try again when the request fails, then the rows once it works; the automatic tile shows a dash", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await cleanScene();
    await logRow(agency.orgId, "balance_reminder", "sent");
    let fail = true;
    await page.route("**/api/v2/channels/activity", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, message: "boom" }) }) : route.continue()));
    await openPage(page, agency.adminEmail);
    const activity = page.getByTestId("integrations-activity");
    await expect(activity).toContainText("Activity could not be loaded.");
    await expect(activity).not.toContainText("Nothing yet.");
    await expect(tile(page, "auto-sent")).toHaveText("—");
    fail = false;
    await page.getByTestId("button-activity-retry").click();
    await expect(activity).toContainText("1 balance reminder sent");
    await expect(page.getByTestId("button-activity-retry")).toHaveCount(0);
    await expect(tile(page, "auto-sent")).toHaveText("1");
  });

  test("a connection older than 30 days is left out of the list, and 'Nothing yet.' shows only when the request worked and found nothing", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await fakeProviders.configure({ channels: [{ ...WA, created_at: daysAgo(45) }], channelTypes: ALL_TYPES, health: [] });
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("integrations-activity")).toContainText("Nothing yet.");
    await expect(page.getByTestId("integrations-activity")).not.toContainText("connected: E2E WhatsApp");
  });
});

test.describe("who can see it", () => {
  test("a shop manager can open the page and connect, but the Real-time card is the owner's", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await mixedScene();
    await openPage(page, agency.managerEmail);
    await expect(page.getByTestId("integrations-hero")).toBeVisible();
    await expect(page.getByTestId("button-attention-fix-ig-1")).toBeVisible();
    await expect(page.getByTestId("integrations-realtime")).toHaveCount(0);
    await page.getByTestId("button-attention-fix-ig-1").click();
    await expect(page.getByTestId("integrations-link-panel")).toBeVisible();
    await expect.poll(async () => (await events(agency.orgId)).map((e) => e.actor_id)).toEqual([agency.managerId]);
    await expect(page.getByTestId("integrations-activity")).toContainText("reconnect started by Mia Manager", { timeout: 20_000 });
  });

  test("the owner sees the Real-time messages card in the right column of the bottom row", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await cleanScene();
    await openPage(page, agency.adminEmail);
    await expect(page.getByTestId("integrations-realtime")).toBeVisible({ timeout: 30_000 });
    const activity = await page.getByTestId("integrations-activity").boundingBox();
    const realtime = await page.getByTestId("integrations-realtime").boundingBox();
    expect(realtime && activity && realtime.x > activity.x).toBe(true);
  });

  test("an agent, a homeworker and a social media manager cannot open the page or read its activity", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await cleanScene();
    for (const email of [agency.agentEmail, agency.homeworkerEmail, agency.smmEmail]) {
      await signIn(page, email);
      await page.goto("/agency/integrations");
      await expect(page.getByTestId("integrations-page")).toHaveCount(0);
      const res = await page.request.get("/api/v2/channels/activity");
      expect(res.status(), email).toBe(403);
    }
  });

  test("GET /api/v2/channels/activity answers a manager with their own agency's events only", async ({ request }) => {
    const a = await seedMessagesAgency();
    const b = await seedMessagesAgency();
    await mixedScene();
    await logRow(a.orgId, "balance_reminder", "sent");
    await logRow(b.orgId, "departure_reminder", "sent");
    await logRow(b.orgId, "departure_reminder", "sent");
    await queryRows(`insert into channel_events (org_id, channel_type, channel_id, channel_name, event, actor_id) values ($1, 'whatsapp', 'b-secret', 'B secret line', 'disconnected', $2)`, [b.orgId, b.adminId]);

    await expectLoginOk(request, a.managerEmail);
    const mine = await dataOf<{ autoSentThisWeek: number; events: { id: string; kind: string; purpose?: string; accountName?: string | null }[] }>(await request.get("/api/v2/channels/activity"));
    expect(mine.autoSentThisWeek).toBe(1);
    expect(JSON.stringify(mine)).not.toContain("B secret line");
    expect(mine.events.some((e) => e.purpose === "departure_reminder")).toBe(false);
    expect(mine.events.length).toBeLessThanOrEqual(20);
    const kinds = new Set(mine.events.map((e) => e.kind));
    expect(kinds.has("connected")).toBe(true);
    expect(kinds.has("lost_access")).toBe(true);
    expect(kinds.has("auto_sent")).toBe(true);

    await expectLoginOk(request, b.adminEmail);
    const theirs = await dataOf<{ autoSentThisWeek: number; events: { accountName?: string | null }[] }>(await request.get("/api/v2/channels/activity"));
    expect(theirs.autoSentThisWeek).toBe(2);
    expect(theirs.events.some((e) => e.accountName === "B secret line")).toBe(true);
  });

  test("an agent gets 403 and nobody signed in gets 401 from the activity endpoint", async ({ request, playwright, baseURL }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.agentEmail);
    expect((await request.get("/api/v2/channels/activity")).status()).toBe(403);
    const anonymous = await playwright.request.newContext({ baseURL });
    expect((await anonymous.get("/api/v2/channels/activity")).status()).toBe(401);
    await anonymous.dispose();
  });

  test("an agency without a messaging workspace sees the not-set-up note, with dashes in the tiles", async ({ page }) => {
    const agency = await seedMessagesAgency({ connect: false });
    await openHero(page, agency.adminEmail);
    await expect(page.getByTestId("integrations-not-provisioned")).toBeVisible({ timeout: 90_000 });
    await expect(tile(page, "connected")).toHaveText("—");
    await expect(page.getByTestId("integrations-detail")).toHaveCount(0);
  });

  test("Set up messaging says why it cannot, when the server has no platform token", async ({ page }) => {
    // The test server is never given SENDSEVEN_PLATFORM_TOKEN (helpers/safety-guard.ts), so nothing can be created.
    const agency = await seedMessagesAgency({ connect: false });
    await openHero(page, agency.adminEmail);
    await page.getByTestId("button-setup-messaging").click();
    await expect(page.getByTestId("text-setup-messaging-error")).toHaveText("Messaging isn't switched on for Travana yet. Please contact support.");
    await expect(page.getByTestId("button-setup-messaging")).toBeEnabled();
  });
});

/** Like openPage, but for an agency that has no channels to show. */
async function openHero(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.goto("/agency/integrations");
  await expect(page.getByTestId("integrations-hero")).toBeVisible({ timeout: 90_000 });
}
