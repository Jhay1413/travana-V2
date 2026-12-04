/**
 * Notifications arrive live: when one user assigns a task to another, the assignee sees the bell badge and the
 * notifications panel (which opens by itself for a new arrival) appear on the page they are already sitting on, without refocusing, reloading or touching anything.
 * Delivery is over the app's existing server-sent-events stream, sent only to the recipient.
 */
import { expect, test } from "../helpers/fixtures";
import { signIn } from "../helpers/deals";
import { queryRows } from "../helpers/seed";
import { apiCreateTask, workWorld } from "../helpers/work";

test.describe("live notifications", () => {
  test("the assignee sees a new task notification appear on an idle page; a colleague does not get it", async ({ page, browser, baseURL }) => {
    const w = await workWorld(page);

    // B (Bea) sits on the dashboard and does nothing from here on.
    await signIn(page, w.agentB.email);
    await page.goto("/agent-overview");
    await expect(page.getByTestId("button-notifications")).toBeVisible();
    await expect(page.getByTestId("badge-notifications-unread")).toHaveCount(0);

    // A (the default agent) assigns Bea a task from a separate browser session.
    const ctxA = await browser.newContext({ baseURL: baseURL ?? undefined });
    try {
      const pageA = await ctxA.newPage();
      await signIn(pageA, w.agent.email);
      await apiCreateTask(pageA.request, { title: "Quote call", userId: w.agentB.id });
    } finally {
      await ctxA.close();
    }

    // No interaction from B: the badge shows 1 and the panel opens with the notification on its own.
    await expect(page.getByTestId("badge-notifications-unread")).toHaveText("1", { timeout: 15_000 });
    // A new unread arrival auto-opens the notifications panel (the pop-up toast is skipped while it is open).
    const panel = page.getByTestId("panel-notifications");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Task assigned to you");
    await expect(panel).toContainText("Quote call");

    // Privacy: the row belongs to Bea alone, nobody else was notified.
    const rows = await queryRows<{ user_id: string }>(`select user_id from notifications where type = 'task_assigned' and user_id = any($1)`, [[w.agent.id, w.agentB.id, w.manager1.id, w.admin.id]]);
    expect(rows.map((r) => r.user_id)).toEqual([w.agentB.id]);
  });
});
