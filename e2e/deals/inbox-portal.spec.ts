import type { Page } from "@playwright/test";
import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { INBOX_CONVERSATION_ID, PACKAGE_INTENT, stubInbox } from "../helpers/inbox";
import { liveChatConversationId, openCustomerDevice, openTab, portalRow, seedPortalCustomerInAgency, watchPortalIds } from "../helpers/inbox-portal";
import { portalConversation } from "../helpers/portal-screens";
import { seedDealsAgency, seedHomeworker, seedMember } from "../helpers/seed";

/**
 * Customer-portal chats as the "Portal" channel in the staff Inbox. Written, NOT yet run (the test database was not
 * available when this was written). Each customer's portal chat is ONE row in the same list as the SendSeven
 * conversations (stubbed in the browser here), and works the same: unread, reply, Done, snooze, assign, type.
 * A portal id ("portal:<clientId>") must never be sent to /api/v2/conversations or /api/v2/messages.
 */

const SS_ROW = `conversation-row-${INBOX_CONVERSATION_ID}`;

/** An agency, an agent signed in on `page` with the SendSeven side stubbed (one SMS row), and one portal customer. */
async function setup(page: Page, opts: { sendSevenNewest?: boolean } = {}) {
  const agency = await seedDealsAgency();
  await signIn(page, agency.agentEmail);
  const staffClient = await apiCreateClient(page.request);
  // The Inbox opens its top row on load and opening marks it read. The SendSeven row is made the newest so IT is the one opened and
  // the portal rows stay unread until a test opens them (a newer portal row would be auto-opened and show no Unread dot).
  await stubInbox(page, { client: staffClient, intent: PACKAGE_INTENT, lastActivityAt: opts.sendSevenNewest === false ? undefined : new Date(Date.now() + 3_600_000) });
  const customer = await seedPortalCustomerInAgency(agency);
  // The client pane is a side card (not a sheet) from 1500px wide.
  await page.setViewportSize({ width: 1600, height: 1000 });
  return { agency, customer };
}

/** Waits until the customer's message is saved, so the Inbox is asked after it exists. */
async function saved(clientId: string, count: number): Promise<void> {
  await expect.poll(async () => (await portalConversation(clientId)).length).toBe(count);
}

test.describe("inbox: Portal channel", () => {
  test("a customer's message becomes an unread Portal row among the SendSeven rows, with the right client", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello from the portal");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await expect(page.getByTestId(SS_ROW)).toBeVisible();
    await expect(row).toBeVisible();
    await expect(row).toContainText(customer.displayName);
    await expect(row).toContainText("Hello from the portal");
    await expect(row.getByRole("img", { name: "Portal" })).toBeVisible();
    await expect(row.getByLabel("Unread")).toBeVisible();

    // Open it: the thread shows the message under a Portal pill, and the client pane is THIS customer's.
    await row.click();
    const thread = page.getByTestId("thread-pane");
    await expect(thread.getByText("Portal", { exact: true })).toBeVisible();
    await expect(page.getByTestId("conversation-thread")).toContainText("Hello from the portal");
    await expect(page.locator("aside").locator(`a[href="/clients/${customer.clientId}"]`).first()).toBeVisible();
    // Opening marks it read, like the other channels.
    await expect(row.getByLabel("Unread")).toHaveCount(0);

    expect(watch.leaks).toEqual([]);
    expect(watch.portalCalls.length).toBeGreaterThan(0);
    await device.close();
  });

  test("a portal thread has no attachment, template, internal note, Luna, tag, merge or create-enquiry controls", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Quick question");
    await saved(customer.clientId, 1);
    await page.goto("/conversations");
    await portalRow(page, customer.clientId).click();
    await expect(page.getByTestId("conversation-composer")).toBeVisible();

    // Composer: plain text only.
    await expect(page.getByTestId("conversation-composer-input")).toBeVisible();
    await expect(page.getByTestId("conversation-composer-attach")).toHaveCount(0);
    await expect(page.getByTestId("conversation-composer-file-input")).toHaveCount(0);
    await expect(page.getByTestId("composer-luna")).toHaveCount(0);
    await expect(page.getByTestId("composer-window-hint")).toHaveCount(0);
    await expect(page.getByTestId("composer-window-note-update")).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Internal note" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Generate enquiry/ })).toHaveCount(0);

    // Header menu and client pane: no enquiry-from-chat, no Luna auto-reply, no unlink.
    await page.getByTestId("thread-pane").getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("menuitem", { name: "Mark as unread" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Create enquiry/ })).toHaveCount(0);
    await expect(page.getByTestId("conversation-ai-status")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("client-unlink")).toHaveCount(0);
    await expect(page.locator("aside").getByRole("button", { name: /Create enquiry/ })).toHaveCount(0);

    // The same controls are all there on the SendSeven row next to it (nothing was lost for the other channels).
    await page.getByTestId(SS_ROW).click();
    await expect(page.getByTestId("conversation-composer-attach")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Internal note" })).toBeVisible();
    await device.close();
  });

  test("a staff reply reaches the customer in the portal", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Can you help with a holiday?");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    await portalRow(page, customer.clientId).click();
    await page.getByTestId("conversation-composer-input").fill("Of course, where would you like to go?");
    await page.getByTestId("conversation-send").click();
    await expect(page.getByTestId("conversation-thread")).toContainText("Of course, where would you like to go?");
    await expect.poll(async () => (await portalConversation(customer.clientId)).filter((m) => m.sender === "agent").map((m) => m.text)).toEqual(["Of course, where would you like to go?"]);

    // The customer's own chat refreshes every few seconds.
    await expect(device.page.getByTestId("message-log")).toContainText("Of course, where would you like to go?", { timeout: 20_000 });
    // Only one bubble in the Inbox thread (the optimistic one is replaced, not doubled).
    await expect(page.getByTestId("conversation-thread").getByText("Of course, where would you like to go?")).toHaveCount(1);
    expect(watch.leaks).toEqual([]);
    await device.close();
  });

  test("Done moves it to Done; a new customer message reopens it", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("First message");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await row.click();
    await page.getByTestId("conversation-mark-done").click();
    await expect(row).toHaveCount(0);
    await openTab(page, "Done");
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.getByTestId("conversation-reopen")).toBeVisible();

    // The customer writes again: it is back among the open conversations, unread.
    await device.send("One more thing");
    await saved(customer.clientId, 2);
    await page.goto("/conversations");
    await expect(row).toBeVisible();
    await expect(row.getByLabel("Unread")).toBeVisible();
    await openTab(page, "Done");
    await expect(row).toHaveCount(0);

    expect(watch.leaks).toEqual([]);
    await device.close();
  });

  test("Reopen brings a Done chat back to Open", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hi");
    await saved(customer.clientId, 1);
    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await row.click();
    await page.getByTestId("conversation-mark-done").click();
    await expect(row).toHaveCount(0);
    await openTab(page, "Done");
    await row.click();
    await page.getByTestId("conversation-reopen").click();
    await expect(row).toHaveCount(0);
    await openTab(page, "Open");
    await expect(row).toBeVisible();
    await device.close();
  });

  test("snooze, assign to a colleague, set the type and mark unread all work on a portal row", async ({ page, browser, baseURL }) => {
    const { agency, customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await row.click();

    // Assign to a colleague (the agency owner) from the same picker as the other channels.
    await page.getByTestId("conversation-assign").click();
    await page.getByTestId(`conversation-assign-${agency.adminId}`).click();
    await expect(page.getByTestId("conversation-assign")).toContainText("Olive Owner");
    await page.getByTestId("conversation-assign").click();
    await page.getByTestId("conversation-unassign").click();
    await expect(page.getByTestId("conversation-assign")).toContainText("Unassigned");

    // Type: Sales, then it shows on the control.
    await page.getByTestId("conversation-type").click();
    await page.getByTestId("conversation-type-sales").click();
    await expect(page.getByTestId("conversation-type")).toContainText("Sales");

    // Mark as unread lights the row up again.
    await expect(row.getByLabel("Unread")).toHaveCount(0);
    await page.getByTestId("thread-pane").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Mark as unread" }).click();
    await expect(row.getByLabel("Unread")).toBeVisible();

    // Snooze: it leaves Open, shows under Snoozed, and Wake now brings it back.
    await row.click();
    await page.getByTestId("conversation-snooze").click();
    await page.getByRole("menuitem", { name: /Tomorrow morning/ }).click();
    await expect(row).toHaveCount(0);
    await openTab(page, "Snoozed");
    await expect(row).toBeVisible();
    await row.click();
    // The row's own hover button has the same name, so take the one in the thread header.
    await page.getByTestId("thread-pane").getByRole("button", { name: "Wake now" }).click();
    await expect(row).toHaveCount(0);
    await openTab(page, "Open");
    await expect(row).toBeVisible();

    expect(watch.leaks).toEqual([]);
    await device.close();
  });

  test("a second customer makes a second, separate row and thread", async ({ page, browser, baseURL }) => {
    const { agency, customer } = await setup(page);
    const second = await seedPortalCustomerInAgency(agency, { firstName: "Quinn" });
    const d1 = await openCustomerDevice(browser, baseURL, customer);
    const d2 = await openCustomerDevice(browser, baseURL, second);
    await d1.send("I am the first customer");
    await d2.send("I am the second customer");
    await saved(customer.clientId, 1);
    await saved(second.clientId, 1);

    await page.goto("/conversations");
    const r1 = portalRow(page, customer.clientId);
    const r2 = portalRow(page, second.clientId);
    await expect(r1).toBeVisible();
    await expect(r2).toBeVisible();
    await expect(page.getByTestId("inbox-list-pane").locator('[data-testid^="conversation-row-portal:"]')).toHaveCount(2);

    await r2.click();
    await expect(page.getByTestId("conversation-thread")).toContainText("I am the second customer");
    await expect(page.getByTestId("conversation-thread")).not.toContainText("I am the first customer");
    await r1.click();
    await expect(page.getByTestId("conversation-thread")).toContainText("I am the first customer");
    await expect(page.getByTestId("conversation-thread")).not.toContainText("I am the second customer");
    await d1.close();
    await d2.close();
  });

  test("a new customer message appears in an open Inbox without reloading", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("First");
    await saved(customer.clientId, 1);
    await page.goto("/conversations");
    await portalRow(page, customer.clientId).click();
    await expect(page.getByTestId("conversation-thread")).toContainText("First");

    await device.send("Second, while you are looking");
    await expect(page.getByTestId("conversation-thread")).toContainText("Second, while you are looking", { timeout: 30_000 });
    await device.close();
  });

  test("the notification link /conversations?conversation=portal%3A<id> opens that conversation", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Opened from a notification");
    await saved(customer.clientId, 1);

    await page.goto(`/conversations?conversation=portal%3A${customer.clientId}`);
    await expect(page.getByTestId("conversation-thread")).toContainText("Opened from a notification");
    await expect(page.getByTestId("thread-pane")).toContainText(customer.displayName);
    await expect(portalRow(page, customer.clientId)).toHaveAttribute("aria-current", "true");
    expect(watch.leaks).toEqual([]);
    await device.close();
  });

  test("the ?client= link opens the client's portal chat", async ({ page, browser, baseURL }) => {
    // The stub maps every client to its SendSeven contact, so here the portal row must be the newest for the link to land on it.
    const { customer } = await setup(page, { sendSevenNewest: false });
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Found by client id");
    await saved(customer.clientId, 1);
    await page.goto(`/conversations?client=${customer.clientId}`);
    await expect(page.getByTestId("conversation-thread")).toContainText("Found by client id");
    await device.close();
  });

  test("an agency with no SendSeven still sees and answers its portal conversations", async ({ page, browser, baseURL }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    // Every SendSeven-backed endpoint fails, as it does for an agency that never connected SendSeven.
    await page.route(/\/api\/v2\/(conversations|messages|inboxes|channels|comments|whatsapp-updates|conversation-integration)(\/|\?|$)/, (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ success: false, message: "SendSeven is not connected" }) }),
    );
    const customer = await seedPortalCustomerInAgency(agency);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Anyone there?");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await expect(row).toBeVisible();
    await expect(page.getByText("Couldn't load conversations.")).toHaveCount(0);
    await row.click();
    await expect(page.getByTestId("conversation-thread")).toContainText("Anyone there?");
    await page.getByTestId("conversation-composer-input").fill("Yes, we are here.");
    await page.getByTestId("conversation-send").click();
    await expect(device.page.getByTestId("message-log")).toContainText("Yes, we are here.", { timeout: 20_000 });
    expect(watch.leaks).toEqual([]);
    await device.close();
  });

  test("another agency's staff cannot see or open the conversation (404)", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Private to the first agency");
    await saved(customer.clientId, 1);
    await device.close();

    const other = await seedDealsAgency();
    const ctx = await browser.newContext({ baseURL });
    const otherPage = await ctx.newPage();
    await signIn(otherPage, other.agentEmail);
    const id = encodeURIComponent(`portal:${customer.clientId}`);
    expect((await otherPage.request.get(`/api/v2/portal-conversations/${id}`)).status()).toBe(404);
    expect((await otherPage.request.get(`/api/v2/portal-conversations/${id}/messages`)).status()).toBe(404);
    expect((await otherPage.request.post(`/api/v2/portal-conversations/${id}/messages`, { data: { text: "intruder" } })).status()).toBe(404);
    expect((await otherPage.request.post(`/api/v2/portal-conversations/${id}/read`)).status()).toBe(404);
    const list = await otherPage.request.get("/api/v2/portal-conversations");
    expect(list.status()).toBe(200);
    expect(JSON.stringify(await list.json())).not.toContain(customer.clientId);
    // The customer's chat is untouched.
    expect((await portalConversation(customer.clientId)).map((m) => m.sender)).toEqual(["client"]);

    // And the screen shows no row and never opens it.
    await stubInbox(otherPage, { client: await apiCreateClient(otherPage.request), intent: PACKAGE_INTENT });
    await otherPage.goto(`/conversations?conversation=portal%3A${customer.clientId}`);
    await expect(otherPage.getByTestId("inbox-list-pane")).toBeVisible();
    await expect(portalRow(otherPage, customer.clientId)).toHaveCount(0);
    await expect(otherPage.getByText("Private to the first agency")).toHaveCount(0);
    await ctx.close();
  });

  test("a homeworker has no Inbox, but still sees the customer's chat on Live Chat", async ({ page, browser, baseURL }) => {
    const agency = await seedDealsAgency();
    const customer = await seedPortalCustomerInAgency(agency);
    // The homeworker joins before the customer writes: the bridge puts the agency's members into the chat when the first message arrives.
    const homeworker = await seedHomeworker(agency.orgId);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello team");
    await saved(customer.clientId, 1);
    await device.close();

    await signIn(page, homeworker.email);
    const watch = watchPortalIds(page);
    // No Inbox: the API refuses and the page is not offered.
    expect((await page.request.get("/api/v2/portal-conversations")).status()).toBe(403);
    await page.goto("/conversations");
    await expect(page.getByTestId("inbox-list-pane")).toHaveCount(0);
    // Live Chat still has it.
    await page.goto("/chat");
    await expect(page.getByTestId("chat-conversation-list")).toContainText(customer.displayName.split(" ")[1]);
    expect(watch.leaks).toEqual([]);
  });

  test("an Inbox user does not see the customer's chat on Live Chat (list, API and unread are Inbox-only)", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello team");
    await saved(customer.clientId, 1);

    // The customer's chat IS in the Inbox...
    await page.goto("/conversations");
    await expect(portalRow(page, customer.clientId)).toBeVisible();
    // ...and not on Live Chat: not listed, not in the API, no unread there.
    await page.goto("/chat");
    await expect(page.getByTestId("chat-conversation-list")).toBeVisible();
    await expect(page.getByTestId("chat-conversation-list")).not.toContainText(customer.displayName.split(" ")[1]);
    await expect(page.getByTestId("chat-conversation-list").getByText("PORTAL")).toHaveCount(0);
    const list = await page.request.get("/api/v2/chat/conversations");
    expect(list.status()).toBe(200);
    const conversations = ((await list.json()) as { data: { portalClientId: string | null; unreadCount: number }[] }).data;
    expect(conversations.filter((c) => c.portalClientId)).toEqual([]);
    await device.close();
  });

  test("an old /chat?conversation=<id> link (notification, bookmark) redirects to the Inbox conversation, replacing the history entry", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello team");
    await saved(customer.clientId, 1);
    const chatId = await liveChatConversationId(customer.clientId);

    await page.goto("/conversations");
    await page.goto(`/chat?conversation=${chatId}`);
    await expect(page).toHaveURL(new RegExp(`/conversations\\?conversation=portal%3A${customer.clientId}`));
    await expect(page.getByTestId("conversation-thread")).toContainText("Hello team");
    // Back does not return to /chat (the redirect replaced that entry, so there is no loop).
    await page.goBack();
    await expect(page).not.toHaveURL(/\/chat/);

    // The server answers the by-id call with a 409 that names the Inbox target, and nothing is written.
    const read = await page.request.get(`/api/v2/chat/conversations/${chatId}/messages`);
    expect(read.status()).toBe(409);
    expect(await read.json()).toMatchObject({ code: "PORTAL_CHAT_MOVED_TO_INBOX", inboxConversationId: `portal:${customer.clientId}` });
    const write = await page.request.post(`/api/v2/chat/conversations/${chatId}/messages`, { data: { content: "<p>sneaky</p>" } });
    expect(write.status()).toBe(409);
    expect((await portalConversation(customer.clientId)).map((m) => m.sender)).toEqual(["client"]);
    await device.close();
  });

  test("Live Chat between colleagues still works for an Inbox user", async ({ page }) => {
    const agency = await seedDealsAgency();
    const colleague = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent", firstName: "Col", lastName: "League" });
    await signIn(page, agency.agentEmail);
    await page.goto("/chat");
    await page.getByTestId("button-new-chat").click();
    await page.getByTestId(`chat-user-${colleague.id}`).click();
    await expect(page.getByTestId("chat-messages-area")).toBeVisible();
    await page.getByTestId("chat-editor").click();
    await page.keyboard.type("Lunch at one?");
    await page.getByTestId("button-chat-send").click();
    await expect(page.getByTestId("chat-messages-area")).toContainText("Lunch at one?");
    // A normal chat is never redirected.
    await expect(page).toHaveURL(/\/chat/);
  });

  test("a homeworker's old /chat?conversation=<id> link still opens the chat on Live Chat (no redirect)", async ({ page, browser, baseURL }) => {
    const agency = await seedDealsAgency();
    const customer = await seedPortalCustomerInAgency(agency);
    // The homeworker joins before the customer writes: the bridge puts the agency's members into the chat when the first message arrives.
    const homeworker = await seedHomeworker(agency.orgId);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Hello team");
    await saved(customer.clientId, 1);
    const chatId = await liveChatConversationId(customer.clientId);
    await device.close();

    await signIn(page, homeworker.email);
    await page.goto(`/chat?conversation=${chatId}`);
    await expect(page).toHaveURL(/\/chat\?conversation=/);
    await expect(page.getByTestId("chat-messages-area")).toContainText("Hello team");
  });

  test("no request ever sends a portal id to /api/v2/conversations or /api/v2/messages", async ({ page, browser, baseURL }) => {
    const { customer } = await setup(page);
    const watch = watchPortalIds(page);
    const device = await openCustomerDevice(browser, baseURL, customer);
    await device.send("Walk through everything");
    await saved(customer.clientId, 1);

    await page.goto("/conversations");
    const row = portalRow(page, customer.clientId);
    await row.click();
    await page.getByTestId("conversation-composer-input").fill("Reply");
    await page.getByTestId("conversation-send").click();
    await expect(page.getByTestId("conversation-thread")).toContainText("Reply");
    // Typing pings, mark read/unread, assign, type, snooze and Done are the actions that used to hit SendSeven.
    await page.getByTestId("conversation-composer-input").pressSequentially("typing…");
    await page.getByTestId("conversation-assign").click();
    await page.getByTestId("conversation-assign-me").click();
    await page.getByTestId("conversation-type").click();
    await page.getByTestId("conversation-type-admin").click();
    await page.getByTestId("thread-pane").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Mark as unread" }).click();
    await page.getByTestId("conversation-mark-done").click();
    await expect(row).toHaveCount(0);
    await page.goto(`/conversations?conversation=portal%3A${customer.clientId}`);
    await expect(page.getByTestId("conversation-thread")).toBeVisible();

    expect(watch.leaks).toEqual([]);
    expect(watch.portalCalls.some((c) => c.startsWith("GET /api/v2/portal-conversations/portal:"))).toBe(true);
    await device.close();
  });
});
