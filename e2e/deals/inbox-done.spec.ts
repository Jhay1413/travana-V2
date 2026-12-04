import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { seedDealsAgency } from "../helpers/seed";

/**
 * "Done" on an inbox conversation: the row must leave the Open list at once and stay gone (no flash back, even while
 * the list refetches), and the selection must move to the row that followed it, not jump to the top.
 * Every inbox endpoint is answered in the browser; the stub keeps a tiny server state so the Open list only drops
 * the conversation once the snooze request has been accepted.
 */

const IDS = ["conv-done-1", "conv-done-2", "conv-done-3"] as const;

test.describe("inbox: mark done", () => {
  test("the row vanishes, stays gone, and the next conversation is selected", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    await apiCreateClient(page.request);

    const now = new Date().toISOString();
    const snoozed = new Set<string>();
    const conversation = (id: string, n: number) => ({
      id,
      tenant_id: "t1",
      channel_id: "ch1",
      channel_type: "sms",
      status: "open",
      created_at: now,
      updated_at: now,
      // Descending activity keeps the list order stable: 1, 2, 3.
      last_message_at: new Date(Date.now() - n * 60_000).toISOString(),
      contact_id: `contact-${id}`,
      contact: { id: `contact-${id}`, name: `Done Test ${n}`, phone: "07700900111" },
      needs_reply: false,
      snoozed_until: snoozed.has(id) ? new Date(Date.now() + 365 * 86_400_000).toISOString() : null,
      last_message: { id: `m-${id}`, text: `hello ${n}`, created_at: now, direction: "inbound", message_type: "text" },
    });
    const ok = (data: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    const pagination = (total: number) => ({ total, page: 1, page_size: 25, total_pages: 1, has_next: false, has_prev: false });

    await page.route(/\/api\/v2\/(conversations|messages|inboxes|channels|comments|whatsapp-updates|contact-links|conversation-integration|ai-enquiry)(\/|\?|$)/, async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const method = route.request().method();
      if (path === "/api/v2/inboxes") return route.fulfill(ok({ items: [] }));
      if (path === "/api/v2/conversations/badge-counts") {
        return route.fulfill(ok({ unanswered_assigned_to_me: 0, unassigned_count: 0, total_unanswered: 0, open_count: IDS.length - snoozed.size, snoozed_count: snoozed.size, is_multi_agent: false }));
      }
      const snoozeMatch = path.match(/^\/api\/v2\/conversations\/([^/]+)\/snooze$/);
      if (snoozeMatch && method === "POST") {
        // Slow enough that a refetch can land before the server has the snooze.
        await new Promise((r) => setTimeout(r, 400));
        snoozed.add(snoozeMatch[1]);
        return route.fulfill(ok(conversation(snoozeMatch[1], 1)));
      }
      if (path === "/api/v2/conversations" && method === "GET") {
        const status = url.searchParams.get("status");
        const open = IDS.map((id, i) => conversation(id, i + 1)).filter((c) => !snoozed.has(c.id));
        const items = status === "snoozed" ? IDS.filter((id) => snoozed.has(id)).map((id) => conversation(id, IDS.indexOf(id) + 1)) : open;
        return route.fulfill(ok({ items, pagination: pagination(items.length) }));
      }
      const single = path.match(/^\/api\/v2\/conversations\/([^/]+)$/);
      if (single && method === "GET") return route.fulfill(ok(conversation(single[1], IDS.indexOf(single[1] as (typeof IDS)[number]) + 1)));
      if (path === "/api/v2/messages" && method === "GET") return route.fulfill(ok({ items: [], pagination: pagination(0) }));
      if (path === "/api/v2/messages" && method === "POST") return route.fulfill(ok({ id: "note-1" }));
      if (path.endsWith("/previous")) return route.fulfill(ok({ items: [], total_previous: 0, distinct_channel_count: 0, mergeable: false }));
      if (path.endsWith("/ai-state")) return route.fulfill(ok({ enabled: false }));
      return route.fulfill(ok({ items: [] }));
    });

    await page.goto("/conversations");
    const row = (id: string) => page.getByTestId(`conversation-row-${id}`);
    await expect(row(IDS[0])).toBeVisible();
    await expect(row(IDS[1])).toBeVisible();

    // Select the middle conversation, then mark it done from its hover actions.
    await row(IDS[1]).click();
    await expect(row(IDS[1])).toHaveAttribute("aria-current", "true");
    await row(IDS[1]).hover();
    await row(IDS[1]).locator('button[aria-label="Done"], button[title="Done"]').first().click();

    // Gone immediately, and it never flashes back while the list refetches.
    await expect(row(IDS[1])).toHaveCount(0);
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(500);
      await expect(row(IDS[1])).toHaveCount(0);
    }

    // The following row is selected, not the top one; the others kept their order.
    await expect(row(IDS[2])).toHaveAttribute("aria-current", "true");
    await expect(row(IDS[0])).not.toHaveAttribute("aria-current", "true");
    await expect(row(IDS[0])).toBeVisible();
  });
});
