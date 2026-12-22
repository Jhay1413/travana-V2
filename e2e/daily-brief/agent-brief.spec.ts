/**
 * The Agent brief (/agency/daily-brief/agents/:agentId, agency owner). Read-only: one seeded world is shared by the tests in the
 * first describe; the tests that write (the 1-to-1 note, ticking a task) keep their own agency in the second.
 *
 * Covered: reaching it from the Daily Brief agents table and from both admin dashboard team cards, the Back and View profile links,
 * the booking (profit and the deposit text), the sent quote, the profit card, the Yesterday toggle and its ?day=yesterday URL,
 * the agent switcher, "Not tracked yet" for first reply / online since / lost reason (and no calls figure), the payments to chase
 * (pounds still to pay and due / overdue words), saving the note (kept after a reload, and its words never reach the activity
 * log), and ticking a task from the brief.
 *
 * Not covered here: who may open it (agent-brief-access.spec.ts).
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, signIn } from "../helpers/deals";
import { AB, fetchAgentBrief, openAgentBrief } from "../helpers/agent-brief";
import { insertPayment } from "../helpers/balances";
import { fetchActivity, waitForActivity } from "../helpers/activity-log";
import { dayKey, gbp, seedBriefWorld, type BriefWorld } from "../helpers/daily-brief";
import { expect, test } from "../helpers/fixtures";
import { londonAt } from "../helpers/london";
import { enquiryDeal, markLost, quoteDeal } from "../helpers/pipeline";
import { queryRows } from "../helpers/seed";
import { sharedWorld } from "../helpers/shared-world";
import { apiCreateTask, dbTask, workWorld } from "../helpers/work";

interface World extends BriefWorld {
  todayQuoteId: string;
  yesterdayQuoteId: string;
  lostId: string;
  annName: string;
}

/** Ann (shop 1): booked today (240, £500 deposit paid, leaves in 3 days), a quote sent today and one yesterday, one lost enquiry. */
async function seed(page: Page): Promise<World> {
  const b = await seedBriefWorld(page);
  const { w, now } = b;
  await insertPayment(b.annToday.bookingId, 50_000);

  await signIn(page, w.agent.email);
  const client = await apiCreateClient(page.request);
  const bw = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
  const today = await quoteDeal(page.request, bw, { title: "Brief quote today", sales_price: "1800.00", package_commission: "150.00" });
  await queryRows(`update quote_table set quote_sent_at = $2::timestamptz where id = $1`, [today.entityId, now.toISOString()]);
  const yest = await quoteDeal(page.request, bw, { title: "Brief quote yesterday", sales_price: "1600.00", package_commission: "130.00" });
  await queryRows(`update quote_table set quote_sent_at = $2::timestamptz where id = $1`, [yest.entityId, londonAt(dayKey(now, -1), "12:00").toISOString()]);
  const enquiry = await enquiryDeal(page.request, bw);
  await markLost(page.request, enquiry.transactionId);

  await signIn(page, w.admin.email);
  const annName = (await fetchAgentBrief(page, w.agent.id)).agent.name;
  return { ...b, todayQuoteId: today.entityId, yesterdayQuoteId: yest.entityId, lostId: enquiry.transactionId, annName };
}

test.describe("the Agent brief (read only)", () => {
  const shared = sharedWorld(seed, async (page, w) => {
    await signIn(page, w.w.admin.email);
  });

  test("clicking an agent's name on the Daily Brief opens that agent's brief, and Back and View profile work", async ({ page }) => {
    const w = await shared.use(page);
    await page.goto("/agency/daily-brief");
    await expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId(`brief-agent-link-${w.w.agent.id}`)).toHaveText(w.annName);
    await page.getByTestId(`brief-agent-link-${w.w.agent.id}`).click();

    await expect(page).toHaveURL(new RegExp(`/agency/daily-brief/agents/${w.w.agent.id}$`));
    await expect(page.getByTestId("agent-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("agent-brief-name")).toHaveText(w.annName);
    await expect(page.getByTestId("agent-brief-live-chip")).toBeVisible();

    await page.getByTestId("agent-brief-back").click();
    await expect(page).toHaveURL(/\/agency\/daily-brief$/);
    await expect(page.getByTestId("daily-brief-page")).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId("agent-brief-page")).toBeVisible();
    await expect(page.getByTestId("agent-brief-profile-link")).toHaveAttribute("href", `/agents/${w.w.agent.id}`);
    await page.getByTestId("agent-brief-profile-link").click();
    await expect(page).toHaveURL(new RegExp(`/agents/${w.w.agent.id}$`));
    await expect(page.getByTestId("agent-brief-page")).toHaveCount(0);
  });

  test("both team cards on the admin dashboard link a name to the agent's brief", async ({ page }) => {
    const w = await shared.use(page);
    const id = w.w.agent.id;
    for (const card of ["team-sales", "team-activity"]) {
      await page.goto("/agency/overview");
      const row = page.getByTestId(`row-${card}-${id}`);
      await expect(row, card).toBeVisible({ timeout: 90_000 });
      await row.getByRole("link").first().click();
      await expect(page, card).toHaveURL(new RegExp(`/agency/daily-brief/agents/${id}$`));
      await expect(page.getByTestId("agent-brief-name"), card).toHaveText(w.annName, { timeout: 90_000 });
    }
  });

  test("today shows the booking with its profit and deposit text, the sent quote and the profit card", async ({ page }) => {
    const w = await shared.use(page);
    await openAgentBrief(page, w.w.agent.id);

    // Profit today: the 240 booking, 1 booking.
    await expect(page.getByTestId("agent-brief-top-profit")).toContainText("Profit today");
    await expect(page.getByTestId("agent-brief-top-profit")).toContainText(gbp(240));
    await expect(page.getByTestId("agent-brief-top-profit")).toContainText("From 1 booking");

    // Bookings: Ann's booking, price 2,400, profit 240, £500 deposit paid and £1,900 still due.
    const booking = page.getByTestId(`agent-brief-booking-${w.annToday.bookingId}`);
    await expect(page.getByTestId("agent-brief-bookings-count")).toHaveText("1");
    await expect(booking).toContainText(gbp(2400));
    await expect(booking).toContainText(gbp(240));
    await expect(booking).toContainText(/Deposit £500 paid, £1,900 due \w{3} \d+ \w{3}/);
    await expect(page.getByTestId(`agent-brief-booking-${w.samToday.bookingId}`)).toHaveCount(0);

    // Quotes: the one sent today, not yesterday's.
    const quote = page.getByTestId(`agent-brief-quote-${w.todayQuoteId}`);
    await expect(page.getByTestId("agent-brief-quotes-count")).toHaveText("1");
    await expect(quote).toContainText(gbp(1800));
    await expect(quote).toContainText(gbp(150));
    await expect(quote).toContainText("Sent");
    await expect(page.getByTestId(`agent-brief-quote-${w.yesterdayQuoteId}`)).toHaveCount(0);

    // The page agrees with the API.
    const api = await fetchAgentBrief(page, w.w.agent.id);
    expect(api.kpis).toMatchObject({ dayProfit: 240, dayBookings: 1 });
    expect(api.bookings.map((x) => x.id)).toEqual([w.annToday.bookingId]);
  });

  test("Yesterday shows yesterday's booking and quote and puts ?day=yesterday in the URL; Today takes it out again", async ({ page }) => {
    const w = await shared.use(page);
    await openAgentBrief(page, w.w.agent.id);
    await page.getByTestId("agent-brief-day-yesterday").click();

    await expect(page).toHaveURL(/\?day=yesterday$/);
    await expect(page.getByTestId("agent-brief-final-chip")).toBeVisible();
    await expect(page.getByTestId("agent-brief-live-chip")).toHaveCount(0);
    await expect(page.getByTestId("agent-brief-top-profit")).toContainText("Profit yesterday");
    await expect(page.getByTestId("agent-brief-top-profit")).toContainText(gbp(100));
    await expect(page.getByTestId(`agent-brief-booking-${w.annYesterday.bookingId}`)).toBeVisible();
    await expect(page.getByTestId(`agent-brief-booking-${w.annToday.bookingId}`)).toHaveCount(0);
    await expect(page.getByTestId(`agent-brief-quote-${w.yesterdayQuoteId}`)).toContainText(gbp(1600));
    await expect(page.getByTestId(`agent-brief-quote-${w.todayQuoteId}`)).toHaveCount(0);

    await page.getByTestId("agent-brief-day-today").click();
    await expect(page).not.toHaveURL(/day=/);
    await expect(page.getByTestId("agent-brief-live-chip")).toBeVisible();
    await expect(page.getByTestId(`agent-brief-booking-${w.annToday.bookingId}`)).toBeVisible();

    // A link straight to yesterday opens yesterday.
    await openAgentBrief(page, w.w.agent.id, "?day=yesterday");
    await expect(page.getByTestId("agent-brief-final-chip")).toBeVisible();
    await expect(page.getByTestId(`agent-brief-booking-${w.annYesterday.bookingId}`)).toBeVisible();
  });

  test("the agent switcher changes the agent and keeps the day", async ({ page }) => {
    const w = await shared.use(page);
    await openAgentBrief(page, w.w.agent.id, "?day=yesterday");
    await expect(page.getByTestId(`agent-brief-chip-${w.w.agent.id}`)).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId(`agent-brief-chip-${w.w.agent2.id}`).click();
    await expect(page).toHaveURL(new RegExp(`/agents/${w.w.agent2.id}\\?day=yesterday$`));
    await expect(page.getByTestId("agent-brief-name")).toHaveText("Sam Secondshop");
    await expect(page.getByTestId(`agent-brief-chip-${w.w.agent2.id}`)).toHaveAttribute("aria-pressed", "true");
    // Sam booked nothing yesterday; Ann's booking is not shown on his page.
    await expect(page.getByTestId("agent-brief-bookings-empty")).toBeVisible();
    await expect(page.getByTestId(`agent-brief-booking-${w.annYesterday.bookingId}`)).toHaveCount(0);
  });

  test("figures Travana does not store say 'Not tracked yet', and there is no calls figure", async ({ page }) => {
    const w = await shared.use(page);
    await openAgentBrief(page, w.w.agent.id);

    await expect(page.getByTestId("agent-brief-stat-reply")).toContainText("Not tracked yet");
    await expect(page.getByTestId("agent-brief-line")).toContainText("online since: not tracked yet");
    await expect(page.getByTestId("agent-brief-stat-messages")).toContainText("Online since: Not tracked yet");
    await expect(page.getByTestId("agent-brief-stat-lost")).toContainText("Reasons: not tracked yet");
    await expect(page.getByTestId(`agent-brief-lost-${w.lostId}`)).toContainText("Not tracked yet");
    await expect(page.getByTestId("agent-brief-lost-count")).toHaveText("1");
    await expect(page.getByTestId("agent-brief-stats")).not.toContainText(/calls?\b/i);
  });

  test("payments to chase show the pounds still to pay and how late or when due", async ({ page }) => {
    const w = await shared.use(page);
    // Ann: 2,400 sold, 500 recorded, so 1,900 still to pay; the final balance is long overdue.
    await openAgentBrief(page, w.w.agent.id);
    const ann = page.getByTestId(`agent-brief-payment-${w.annToday.bookingId}`);
    await expect(ann).toContainText(gbp(1900));
    await expect(ann).toContainText("95 days overdue");
    expect((await fetchAgentBrief(page, w.w.agent.id)).payments.find((p) => p.bookingId === w.annToday.bookingId)).toMatchObject({ amount: 1900, daysOverdue: 95 });

    // Sam: 600 sold (profit 60), nothing recorded, so all 600 is still to pay, and it falls due today.
    await openAgentBrief(page, w.w.agent2.id);
    const sam = page.getByTestId(`agent-brief-payment-${w.samToday.bookingId}`);
    await expect(sam).toContainText(gbp(600));
    await expect(sam).toContainText("Due today");
    await expect(page.getByTestId(`agent-brief-payment-${w.annToday.bookingId}`)).toHaveCount(0);
  });
});

test.describe("the Agent brief (writes)", () => {
  test("a 1-to-1 note is kept after a reload, and its words never reach the activity log", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await openAgentBrief(page, w.agent.id);
    const secret = `Agreed to chase the Zanzibar-${Date.now().toString(36)} balance`;

    await expect(page.getByTestId("agent-brief-note")).toHaveValue("");
    await page.getByTestId("agent-brief-note").fill(secret);
    const saved = page.waitForResponse((r) => r.url().includes(`${AB}/${w.agent.id}/notes`) && r.request().method() === "PUT");
    await page.getByTestId("agent-brief-note-save").click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByTestId("agent-brief-note-status")).toContainText("Saved at");
    await expect(page.getByTestId("agent-brief-note-status")).toContainText("Only managers can see these");

    await page.reload();
    await expect(page.getByTestId("agent-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("agent-brief-note")).toHaveValue(secret);
    expect((await fetchAgentBrief(page, w.agent.id)).note.body).toBe(secret);
    const read = await page.request.get(`${AB}/${w.agent.id}/notes`);
    expect(read.status()).toBe(200);
    expect(await read.text()).toContain(secret);

    // The log hears that a note was saved about this person, never what it said.
    const row = await waitForActivity(page, { action: "agent_brief.note_update" }, () => true, "the agent_brief.note_update row");
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(JSON.stringify(await fetchActivity(page))).not.toContain(secret);
  });

  test("ticking a task from the brief marks it done, and a refresh keeps it done", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const task = await apiCreateTask(page.request, { title: "Ring the Joneses", userId: w.agent.id });
    await openAgentBrief(page, w.agent.id);

    const row = page.getByTestId(`agent-brief-task-${task.id}`);
    await expect(row).toContainText("Ring the Joneses");
    await expect(page.getByTestId("agent-brief-tasks-summary")).toHaveText("1 open");
    const toggled = page.waitForResponse((r) => r.url().includes(`/api/v2/tasks/${task.id}`) && r.request().method() !== "GET");
    await page.getByRole("checkbox", { name: "Mark done: Ring the Joneses" }).check();
    expect((await toggled).status()).toBeLessThan(300);
    // Kept on the card, struck through and marked Done, so it can be put back.
    await expect(row).toContainText("Done");
    await expect(page.getByTestId("agent-brief-tasks-summary")).toHaveText("0 open");
    await expect.poll(async () => (await dbTask(task.id)).completed).toBe(true);

    await page.reload();
    await expect(page.getByTestId("agent-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId(`agent-brief-task-${task.id}`)).toHaveCount(0);
    await expect(page.getByTestId("agent-brief-tasks-empty")).toBeVisible();
    expect((await fetchAgentBrief(page, w.agent.id)).tasks.items.map((t) => t.id)).not.toContain(task.id);
  });
});
