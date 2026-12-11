import type { Page, Route } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { fakeProviders } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { disconnectAll } from "../helpers/messaging";
import { API, openMessages, seedMessagesAgency } from "../helpers/messages";
import { openCustomerDevice, portalRow, seedPortalCustomerInAgency } from "../helpers/inbox-portal";
import { queryRows } from "../helpers/seed";

/**
 * Ready-made updates: managing them on the Messages page, and using them in the Inbox composer. The Inbox composer is checked
 * against the one fake provider's call log ("zero provider calls until Send"), so this file runs in the serial lane.
 */

test.beforeEach(async () => {
  test.setTimeout(180_000);
  await fakeProviders.reset();
  await fakeProviders.armConnexa();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

const item = (page: Page, title: string) => page.getByTestId(/^updates-item-(?!used)/).filter({ hasText: title });
const name = (page: Page) => page.getByTestId("updates-name");
const message = (page: Page) => page.getByTestId("updates-message-input");

async function newUpdate(page: Page, title: string, text: string, opts: { channels?: string[]; me?: boolean } = {}): Promise<void> {
  await page.getByTestId("updates-new").click();
  await expect(page.getByTestId("updates-editor-heading")).toHaveText("New update");
  await name(page).fill(title);
  await message(page).fill(text);
  if (opts.channels) {
    // Start from the default (WhatsApp + Messenger) and press only what has to change.
    const defaults = ["whatsapp", "messenger"];
    for (const c of ["whatsapp", "messenger", "instagram", "portal"]) {
      if (defaults.includes(c) !== opts.channels.includes(c)) await page.getByTestId(`updates-channel-${c}`).click();
    }
  }
  if (opts.me) await page.getByTestId("updates-visibility-me").click();
  await page.getByTestId("updates-save").click();
}

test.describe("managing ready-made updates on the Messages page", () => {
  test("create with a detail chip and channels, edit, and the saved text is stored with named details", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "updates");
    await expect(page.getByTestId("updates-empty")).toBeVisible();

    await page.getByTestId("updates-new").click();
    await name(page).fill("Welcome back");
    await message(page).fill("Welcome back");
    await page.getByTestId("updates-detail-first_name").click();
    await expect(message(page)).toHaveValue("Welcome back {First name}");
    await expect(page.getByTestId("updates-count")).toContainText("of 700 characters");
    // Defaults: WhatsApp and Messenger on, the whole team.
    await expect(page.getByTestId("updates-channel-whatsapp")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("updates-channel-instagram")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("updates-visibility-team")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("updates-channel-portal").click();
    await page.getByTestId("updates-save").click();
    await expect(page.getByTestId("updates-message")).toContainText("Update saved. Agents can pick it when they reply.");
    await expect(item(page, "Welcome back")).toBeVisible();

    const [row] = await queryRows<{ body: string; channels: string[]; visibility: string }>(`select body, channels, visibility from message_quick_replies where org_id = $1`, [agency.orgId]);
    expect(row).toEqual({ body: "Welcome back {{first_name}}", channels: ["whatsapp", "messenger", "portal"], visibility: "team" });

    // Edit it.
    await message(page).fill("Welcome back {First name}, hope the trip was great");
    await page.getByTestId("updates-save").click();
    await expect(page.getByTestId("updates-message")).toContainText("Update saved.");
    const [edited] = await queryRows<{ body: string }>(`select body from message_quick_replies where org_id = $1`, [agency.orgId]);
    expect(edited.body).toBe("Welcome back {{first_name}}, hope the trip was great");
    // Only the five details an update can carry are offered.
    await expect(page.getByTestId("updates-details").getByRole("button")).toHaveCount(5);
    await expect(page.getByTestId("updates-detail-quote_link")).toHaveCount(0);
  });

  test("refuses a missing name, a missing message and no channel, and stops typing at 700 characters", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "updates");
    await page.getByTestId("updates-new").click();
    await page.getByTestId("updates-save").click();
    await expect(page.getByTestId("updates-error")).toContainText("Give it a name and a message");
    await name(page).fill("x");
    await message(page).fill("y");
    await page.getByTestId("updates-channel-whatsapp").click();
    await page.getByTestId("updates-channel-messenger").click();
    await page.getByTestId("updates-save").click();
    await expect(page.getByTestId("updates-error")).toContainText("Pick at least one channel");
    await message(page).fill("m".repeat(800));
    expect((await message(page).inputValue()).length).toBe(700);
    expect(await queryRows(`select 1 from message_quick_replies where org_id = $1`, [agency.orgId])).toHaveLength(0);
    // The server agrees.
    const res = await page.request.post(API.quickReplies, { data: { title: "t", body: "{{quote_link}}", channels: ["whatsapp"], visibility: "team" } });
    expect(res.status()).toBe(400);
    expect((await page.request.post(API.quickReplies, { data: { title: "t", body: "Hi", channels: [], visibility: "team" } })).status()).toBe(400);
    expect((await page.request.post(API.quickReplies, { data: { title: "t", body: "Hi", channels: ["sms"], visibility: "team" } })).status()).toBe(400);
  });

  test("delete asks the right question: 'Delete for everyone?' for the team, 'Delete this update?' for just me, and Keep it cancels", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "updates");
    await newUpdate(page, "Team one", "For the whole team");
    await expect(page.getByTestId("updates-message")).toBeVisible();
    await newUpdate(page, "Private one", "Only mine", { me: true });
    await expect(item(page, "Private one")).toBeVisible();

    await item(page, "Team one").click();
    await page.getByTestId("updates-delete").click();
    await expect(page.getByTestId("updates-delete-question")).toHaveText("Delete for everyone?");
    await page.getByTestId("updates-delete-cancel").click();
    await expect(page.getByTestId("updates-delete-confirm")).toHaveCount(0);
    expect(await queryRows(`select 1 from message_quick_replies where org_id = $1 and title = 'Team one'`, [agency.orgId])).toHaveLength(1);

    await item(page, "Private one").click();
    await page.getByTestId("updates-delete").click();
    await expect(page.getByTestId("updates-delete-question")).toHaveText("Delete this update?");
    await page.getByTestId("updates-delete-yes").click();
    await expect(page.getByTestId("updates-message")).toContainText("Update deleted.");
    await expect(item(page, "Private one")).toHaveCount(0);
    expect(await queryRows(`select 1 from message_quick_replies where org_id = $1 and title = 'Private one'`, [agency.orgId])).toHaveLength(0);

    await item(page, "Team one").click();
    await page.getByTestId("updates-delete").click();
    await page.getByTestId("updates-delete-yes").click();
    await expect(page.getByTestId("updates-empty")).toBeVisible();
  });

  test("search narrows the list and says so when nothing matches; a colleague's team update cannot be made private", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail, "updates");
    await newUpdate(page, "Airport pickup", "Your driver will meet you");
    await expect(item(page, "Airport pickup")).toBeVisible();
    await newUpdate(page, "Passport reminder", "Please check your passport");
    await expect(item(page, "Passport reminder")).toBeVisible();
    await page.getByTestId("updates-search").fill("passport");
    await expect(item(page, "Passport reminder")).toBeVisible();
    await expect(item(page, "Airport pickup")).toHaveCount(0);
    await page.getByTestId("updates-search").fill("zzzz");
    await expect(page.getByTestId("updates-no-results")).toBeVisible();

    // The shop manager sees the team updates, and "Just me" is not offered on someone else's.
    await openMessages(page, agency.managerEmail, "updates");
    await item(page, "Airport pickup").click();
    await expect(page.getByTestId("updates-visibility-me")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("updates-visibility-reason")).toBeVisible();
  });

  test("the available list for a channel holds only the replies switched on for it", async ({ request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const make = (title: string, channels: string[]) => request.post(API.quickReplies, { data: { title, body: `Hi {{first_name}} ${title}`, channels, visibility: "team" } });
    for (const r of [make("only whatsapp", ["whatsapp"]), make("only portal", ["portal"]), make("insta and portal", ["instagram", "portal"])]) expect((await r).status()).toBe(201);
    const titles = async (channel: string) => (await dataOf<{ items: { title: string }[] }>(await request.get(`${API.quickReplies}/available?channel=${channel}`))).items.map((i) => i.title).sort();
    expect(await titles("whatsapp")).toEqual(["only whatsapp"]);
    expect(await titles("portal")).toEqual(["insta and portal", "only portal"]);
    expect(await titles("instagram")).toEqual(["insta and portal"]);
    expect(await titles("messenger")).toEqual([]);
    expect((await request.get(`${API.quickReplies}/available?channel=sms`)).status()).toBe(400);
  });
});

/** Answers the Inbox's SendSeven calls in the browser with three chats (SMS, email, Messenger) so the composer can be opened on each. */
async function stubChats(page: Page): Promise<void> {
  const now = new Date(Date.now() - 3_600_000).toISOString();
  const chats = [
    { id: "conv-qr-sms", type: "sms", name: "Sam Sms" },
    { id: "conv-qr-email", type: "email", name: "Eve Email" },
    { id: "conv-qr-messenger", type: "messenger", name: "Mo Messenger" },
  ];
  const conversation = (c: (typeof chats)[number], n: number) => ({
    id: c.id,
    tenant_id: "t1",
    channel_id: `ch-${c.type}`,
    channel_type: c.type,
    status: "open",
    created_at: now,
    updated_at: now,
    last_message_at: new Date(Date.now() - (n + 1) * 3_600_000).toISOString(),
    contact_id: `contact-${c.id}`,
    contact: { id: `contact-${c.id}`, name: c.name, phone: "07700900111" },
    needs_reply: false,
    last_message: { id: `m-${c.id}`, text: "hello", created_at: now, direction: "inbound", message_type: "text" },
  });
  const ok = (data: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  const pagination = (total: number) => ({ total, page: 1, page_size: 25, total_pages: 1, has_next: false, has_prev: false });
  await page.route(/\/api\/v2\/(conversations|messages|inboxes|channels|comments|whatsapp-updates|contact-links|conversation-integration|ai-enquiry)(\/|\?|$)/, async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (path === "/api/v2/inboxes") return route.fulfill(ok({ items: [] }));
    if (path === "/api/v2/conversations/badge-counts") return route.fulfill(ok({ unanswered_assigned_to_me: 0, unassigned_count: 0, total_unanswered: 0, open_count: 3, snoozed_count: 0, is_multi_agent: false }));
    if (path === "/api/v2/conversations" && method === "GET") return route.fulfill(ok({ items: chats.map(conversation), pagination: pagination(3) }));
    const single = path.match(/^\/api\/v2\/conversations\/([^/]+)$/);
    if (single && method === "GET") {
      const c = chats.find((x) => x.id === single[1]);
      return c ? route.fulfill(ok(conversation(c, 0))) : route.fulfill(ok({ items: [] }));
    }
    if (path === "/api/v2/messages" && method === "GET") return route.fulfill(ok({ items: [], pagination: pagination(0) }));
    if (path.endsWith("/previous")) return route.fulfill(ok({ items: [], total_previous: 0, distinct_channel_count: 0, mergeable: false }));
    if (path.endsWith("/ai-state")) return route.fulfill(ok({ enabled: false }));
    if (path.startsWith("/api/v2/contact-links/")) return route.fulfill(ok({ contactId: "x", linkedClient: null, suggestions: [], suggestionMatch: "contact" }));
    return route.fulfill(ok({ items: [] }));
  });
}

const providerPosts = async (): Promise<number> => (await fakeProviders.calls()).filter((c) => c.method === "POST").length;

test.describe("using ready-made updates in the Inbox", () => {
  test("an agent fills a reply from the Portal chat: first name filled, amber 'Fill in' note, zero provider calls until Send", { tag: "@smoke" }, async ({ page, browser, baseURL }) => {
    const agency = await seedMessagesAgency();
    // Managers write the replies; the AGENT uses them.
    await expectLoginOk(page.request, agency.adminEmail);
    const make = async (title: string, body: string, channels: string[]) => dataOf<{ id: string }>(await page.request.post(API.quickReplies, { data: { title, body, channels, visibility: "team" } }), 201);
    const trip = await make("Trip details", "Hi {{first_name}}, your trip to {{destination}} is on", ["portal"]);
    const hello = await make("Friendly hello", "Hi {{first_name}}, thanks for getting in touch", ["portal", "whatsapp"]);
    const wa = await make("Only WhatsApp", "WhatsApp only reply", ["whatsapp"]);

    await signIn(page, agency.agentEmail);
    await stubChats(page);
    const customer = await seedPortalCustomerInAgency(agency, { firstName: "Pat" });
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello from the portal");
    await expect.poll(async () => (await queryRows(`select 1 from portal_messages where client_id = $1`, [customer.clientId])).length).toBe(1);
    await device.close();

    await page.goto("/conversations");
    await portalRow(page, customer.clientId).click();
    const button = page.getByTestId("conversation-composer-quick-replies");
    await expect(button).toBeVisible({ timeout: 60_000 });
    const before = await providerPosts();

    await button.click();
    // Only the replies switched on for the Customer Hub are listed.
    await expect(page.getByTestId(`quick-reply-item-${trip.id}`)).toBeVisible();
    await expect(page.getByTestId(`quick-reply-item-${hello.id}`)).toBeVisible();
    await expect(page.getByTestId(`quick-reply-item-${wa.id}`)).toHaveCount(0);
    // The list shows the message as staff read it, never {{first_name}}.
    await expect(page.getByTestId(`quick-reply-item-${trip.id}`)).toContainText("{First name}");
    await page.getByTestId("quick-reply-search").fill("trip");
    await expect(page.getByTestId(`quick-reply-item-${hello.id}`)).toHaveCount(0);
    await page.getByTestId("quick-reply-search").fill("");

    // Choose the one with an unresolved detail (this client has no holiday): the box holds the text and the note says what to fill in.
    await page.getByTestId(`quick-reply-item-${trip.id}`).click();
    const box = page.getByTestId("conversation-composer-input");
    await expect(box).toHaveValue("Hi Pat, your trip to {Destination} is on");
    await expect(page.getByTestId("composer-quick-reply-fill-in")).toHaveText("Fill in: Destination");
    // Nothing was sent: no provider call, no portal message from the agent.
    expect(await providerPosts()).toBe(before);
    expect(await queryRows(`select 1 from portal_messages where client_id = $1 and sender <> 'client'`, [customer.clientId])).toHaveLength(0);
    expect(await fakeProviders.sms()).toHaveLength(0);

    // A second reply is added after what is typed; this one resolves fully, so the amber note goes.
    await box.fill("");
    await button.click();
    await page.getByTestId(`quick-reply-item-${hello.id}`).click();
    await expect(box).toHaveValue("Hi Pat, thanks for getting in touch");
    await expect(page.getByTestId("composer-quick-reply-fill-in")).toHaveCount(0);
    expect(await providerPosts()).toBe(before);

    // Only the agent's own Send sends it.
    await page.getByTestId("conversation-send").click();
    await expect.poll(async () => (await queryRows<{ text: string }>(`select text from portal_messages where client_id = $1 and sender <> 'client'`, [customer.clientId])).map((r) => r.text)).toEqual(["Hi Pat, thanks for getting in touch"]);
    // Both uses were counted.
    await expectLoginOk(page.request, agency.adminEmail);
    const counts = await dataOf<{ items: { id: string; useCount: number }[] }>(await page.request.get(API.quickReplies));
    expect(Object.fromEntries(counts.items.map((i) => [i.id, i.useCount]))).toMatchObject({ [trip.id]: 1, [hello.id]: 1, [wa.id]: 0 });
    expect(await providerPosts()).toBe(before);
  });

  test("the button is absent on SMS and email chats and present on Messenger, which lists only Messenger replies", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const mk = async (title: string, channels: string[]) => dataOf<{ id: string }>(await page.request.post(API.quickReplies, { data: { title, body: `${title} text`, channels, visibility: "team" } }), 201);
    const messenger = await mk("Messenger reply", ["messenger"]);
    const portalOnly = await mk("Portal reply", ["portal"]);
    await signIn(page, agency.agentEmail);
    await apiCreateClient(page.request);
    await stubChats(page);
    await page.goto("/conversations");
    const before = await providerPosts();

    await page.getByTestId("conversation-row-conv-qr-sms").click();
    await expect(page.getByTestId("conversation-composer")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("conversation-composer-quick-replies")).toHaveCount(0);
    await page.getByTestId("conversation-row-conv-qr-email").click();
    await expect(page.getByTestId("conversation-composer")).toBeVisible();
    await expect(page.getByTestId("conversation-composer-quick-replies")).toHaveCount(0);

    await page.getByTestId("conversation-row-conv-qr-messenger").click();
    await expect(page.getByTestId("conversation-composer-quick-replies")).toBeVisible();
    await page.getByTestId("conversation-composer-quick-replies").click();
    await expect(page.getByTestId(`quick-reply-item-${messenger.id}`)).toBeVisible();
    await expect(page.getByTestId(`quick-reply-item-${portalOnly.id}`)).toHaveCount(0);
    await page.getByTestId(`quick-reply-item-${messenger.id}`).click();
    await expect(page.getByTestId("conversation-composer-input")).toHaveValue("Messenger reply text");
    expect(await providerPosts()).toBe(before);
  });

  test("a 'Just me' update is offered only to its owner in the Inbox", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    await dataOf(await page.request.post(API.quickReplies, { data: { title: "Owner private", body: "secret", channels: ["messenger"], visibility: "me" } }), 201);
    await dataOf(await page.request.post(API.quickReplies, { data: { title: "Shared", body: "shared", channels: ["messenger"], visibility: "team" } }), 201);
    await signIn(page, agency.agentEmail);
    await stubChats(page);
    await page.goto("/conversations");
    await page.getByTestId("conversation-row-conv-qr-messenger").click();
    await page.getByTestId("conversation-composer-quick-replies").click();
    await expect(page.getByTestId("quick-reply-list")).toContainText("Shared");
    await expect(page.getByTestId("quick-reply-list")).not.toContainText("Owner private");
  });

  test("with no ready-made update for the channel the popover says so", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.agentEmail);
    await stubChats(page);
    await page.goto("/conversations");
    await page.getByTestId("conversation-row-conv-qr-messenger").click();
    await page.getByTestId("conversation-composer-quick-replies").click();
    await expect(page.getByTestId("quick-reply-empty")).toContainText("No ready-made updates for this channel yet");
  });
});
