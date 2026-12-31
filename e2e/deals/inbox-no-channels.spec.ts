import { apiCreateClient, signIn, type ClientRow } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { stubInbox } from "../helpers/inbox";
import { seedDealsAgency } from "../helpers/seed";

/**
 * The Inbox of an agency with no messaging channel says so, instead of "Everything is answered", and offers the owner a
 * way to Integrations. The inbox endpoints are answered in the browser (except in the last test, which uses the real
 * server for an agency with no messaging workspace).
 */

const NOTICE = "inbox-no-channels";
const BUTTON = "inbox-connect-channel";
const ANSWERED = "Everything is answered. Nice work.";
// The stubbed list is empty, so the client only feeds the stub's unused conversation.
const NOBODY = { id: "none", firstName: "No", surename: "Body", phoneNumber: null } as unknown as ClientRow;

test.describe("inbox: no channels connected", () => {
  test("the owner is told and can go to Integrations in the admin menu", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.adminEmail);
    await stubInbox(page, { client: NOBODY, intent: 500, channels: [], noConversations: true });

    await page.goto("/conversations");
    const notice = page.getByTestId(NOTICE);
    await expect(notice).toContainText("No channels connected yet");
    await expect(notice).toContainText("once a channel is connected in Integrations");
    await expect(page.getByText(ANSWERED)).toHaveCount(0);

    await page.getByTestId(BUTTON).click();
    await expect(page).toHaveURL(/\/agency\/integrations$/);
    await expect(page.getByTestId("integrations-page")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("travana.menu-mode"))).toBe("admin");
  });

  test("an agent is told to ask the owner and gets no button", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    await stubInbox(page, { client: NOBODY, intent: 500, provisioned: false, channels: [], noConversations: true });

    await page.goto("/conversations");
    await expect(page.getByTestId(NOTICE)).toContainText("Ask your agency owner to connect one.");
    await expect(page.getByTestId(BUTTON)).toHaveCount(0);
    await expect(page.getByText(ANSWERED)).toHaveCount(0);
  });

  test("with a channel connected there is no notice", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.adminEmail);
    const client = await apiCreateClient(page.request);
    await stubInbox(page, { client, intent: 500 });

    const channels = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v2/channels");
    await page.goto("/conversations");
    await channels;
    await expect(page.getByTestId("conversation-row-conv-e2e-1")).toBeVisible();
    await expect(page.getByTestId(NOTICE)).toHaveCount(0);
  });

  test("an agency with no messaging workspace gets the notice from the real server", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.adminEmail);

    await page.goto("/conversations");
    await expect(page.getByTestId(NOTICE)).toBeVisible();
    await expect(page.getByTestId(BUTTON)).toBeVisible();

    // Nothing made up: the real server answers an empty list and zero counts, so no rows and no menu badge.
    const list = await page.request.get("/api/v2/conversations?status=open");
    expect(list.status()).toBe(200);
    expect(((await list.json()) as { data: { items: unknown[] } }).data.items).toEqual([]);
    const counts = await page.request.get("/api/v2/conversations/badge-counts");
    expect(counts.status()).toBe(200);
    expect(await counts.json()).toMatchObject({ data: { total_unanswered: 0, open_count: 0 } });
    await expect(page.locator('[data-testid^="conversation-row-"]')).toHaveCount(0);
    await expect(page.getByTestId("badge-nav-conversations")).toHaveCount(0);
  });
});
