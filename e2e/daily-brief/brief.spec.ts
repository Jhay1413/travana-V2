/**
 * The Daily Brief (/agency/daily-brief, agency owner). Read-only: one seeded world is shared by every test here.
 *
 * Covered: the hero (live chip, title, sub-line, Today / Yesterday), the five dark figures against hand-added seeded money
 * (day, rolling seven days, month to date, average, "No target set"), the four count cards with the trend against the same
 * weekday last week, the scope pills (Agency, each shop, Homeworkers) and what narrows, the All agents table (counts,
 * open / overdue tasks and tickets, the overdue list with "N days late", sorting, the Team total row, the link to the agent),
 * the morning meeting points built from the real figures, the feed, the departures next 7 days (what is missing) and the
 * payments to chase (no pound amounts, no Send reminder), and the refused scopes.
 *
 * Not covered here: ticking (writes.spec.ts), who may open the page (access.spec.ts).
 */
import { ukDateString } from "../../server/v2/utils/london-dates";
import { signIn } from "../helpers/deals";
import {
  dayKey, fetchBrief, gbp, longDay, seedBriefWorld, shortDay, startOfDay, sumFacts, sundayOf, weekdayOf,
  type BriefWorld,
} from "../helpers/daily-brief";
import { expect, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { queryRows } from "../helpers/seed";
import { apiCreateTask, apiCreateTicket } from "../helpers/work";
import type { Page } from "@playwright/test";

interface World extends BriefWorld {
  taskId: string;
  ticketId: string;
}

async function seed(page: Page): Promise<World> {
  const b = await seedBriefWorld(page);
  // Ann has one task three days late and one ticket five days late (the owner creates them; the due dates are moved back).
  const task = await apiCreateTask(page.request, { title: "Ring the Smiths", userId: b.w.agent.id });
  const ticket = await apiCreateTicket(page.request, { subject: "Refund query", assignedTo: b.w.agent.id });
  const noon = (back: number) => new Date(Date.parse(`${dayKey(b.now, -back)}T12:00:00Z`)).toISOString();
  await queryRows(`update tasks set due_date = $2::timestamp where id = $1`, [task.id, noon(3)]);
  await queryRows(`update tickets set due_date = $2::timestamp where id = $1`, [ticket.id, noon(5)]);
  return { ...b, taskId: task.id, ticketId: ticket.id };
}

async function openBrief(page: Page): Promise<void> {
  await page.goto("/agency/daily-brief");
  await expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 90_000 });
}

const shopPill = (id: string) => `brief-scope-branch:${id}`;

test.describe("the Daily Brief", () => {
  const shared = sharedWorld(seed, async (page, w) => {
    await signIn(page, w.w.admin.email);
  });

  test("the hero, the five figures and the count cards add up the seeded money", async ({ page }) => {
    const w = await shared.use(page);
    await openBrief(page);

    await expect(page.getByTestId("brief-title")).toHaveText(longDay(w.now));
    await expect(page.getByTestId("brief-live-chip")).toContainText("Live · ");
    await expect(page.getByTestId("brief-subline")).toContainText("Everything happening in the business right now");

    // Day: 240 + 60. Same weekday last week up to now: 90.
    await expect(page.getByTestId("brief-kpi-day-value")).toHaveText(gbp(300));
    await expect(page.getByTestId("brief-kpi-day-sub")).toContainText("From 2 bookings so far");
    await expect(page.getByTestId("brief-kpi-day-trend")).toHaveText(`▲ ${gbp(210)} on last ${weekdayOf(w.now)}`);
    // Last 7 days: the selected day and the six before it (yesterday's 100 counts, last week's 90 does not).
    await expect(page.getByTestId("brief-kpi-week-value")).toHaveText(gbp(sumFacts(w.facts, startOfDay(w.now, -6), startOfDay(w.now, 1))));
    await expect(page.getByTestId("brief-kpi-week-sub")).toHaveText("3 bookings");
    // Month to date, and the average per booking across it.
    const monthStart = `${dayKey(w.now, 0).slice(0, 8)}01`;
    const inMonth = w.facts.filter((f) => ukDateString(f.at) >= monthStart);
    const monthProfit = inMonth.reduce((s, f) => s + f.profit, 0);
    await expect(page.getByTestId("brief-kpi-month-value")).toHaveText(gbp(monthProfit));
    await expect(page.getByTestId("brief-kpi-avg-value")).toHaveText(gbp(monthProfit / inMonth.length));
    // No month target is set in this agency: no percentage is invented.
    await expect(page.getByTestId("brief-kpi-target-value")).toHaveText("No target set");
    await expect(page.getByTestId("brief-kpi-target").getByRole("progressbar")).toHaveCount(0);

    await expect(page.getByTestId("brief-count-bookings-value")).toHaveText("2");
    await expect(page.getByTestId("brief-count-bookings-sub")).toContainText(`more than last ${weekdayOf(w.now)} (so far)`);
    await expect(page.getByTestId("brief-count-lost-value")).toHaveText("0");
    await expect(page.getByTestId("brief-counts")).toContainText("Today so far");
  });

  test("the scope pills narrow the figures, the table and the feed to a shop or to the homeworkers", async ({ page }) => {
    const w = await shared.use(page);
    await openBrief(page);

    for (const id of ["brief-scope-agency", shopPill(w.w.agency.branchId), shopPill(w.w.branch2Id), "brief-scope-homeworkers"]) {
      await expect(page.getByTestId(id), id).toBeVisible();
    }
    await expect(page.getByTestId(shopPill(w.w.branch2Id))).toHaveText(w.shop2Name);

    await page.getByTestId(shopPill(w.w.branch2Id)).click();
    await expect(page.getByTestId("brief-title")).toHaveText(`${longDay(w.now)} · ${w.shop2Name}`);
    await expect(page.getByTestId("brief-kpi-day-value")).toHaveText(gbp(60));
    // A shop has no trend line; its counts show their share of the agency.
    await expect(page.getByTestId("brief-kpi-day-trend")).toHaveCount(0);
    await expect(page.getByTestId("brief-count-bookings-value")).toHaveText("1");
    await expect(page.getByTestId("brief-count-bookings-sub")).toHaveText("1 of 2 across the agency");
    await expect(page.getByTestId(`brief-agent-${w.w.agent2.id}`)).toBeVisible();
    await expect(page.getByTestId(`brief-agent-${w.w.agent.id}`)).toHaveCount(0);
    // Only Sam's activity, only Sam's trips and payments.
    await expect(page.getByTestId("brief-feed").getByTestId("brief-feed-item-booking")).toHaveCount(1);
    await expect(page.getByTestId(`brief-payment-${w.samToday.bookingId}`)).toBeVisible();
    await expect(page.getByTestId(`brief-payment-${w.annToday.bookingId}`)).toHaveCount(0);
    await expect(page.getByTestId("brief-departures-empty")).toBeVisible();

    await page.getByTestId("brief-scope-homeworkers").click();
    await expect(page.getByTestId("brief-title")).toHaveText(`${longDay(w.now)} · Homeworkers`);
    await expect(page.getByTestId("brief-kpi-day-value")).toHaveText(gbp(0));
    await expect(page.getByTestId("brief-kpi-day-sub")).toContainText("No bookings yet");
    await expect(page.getByTestId(`brief-agent-${w.w.homeworker.id}`)).toBeVisible();
    await expect(page.getByTestId(`brief-agent-${w.w.agent2.id}`)).toHaveCount(0);

    await page.getByTestId("brief-scope-agency").click();
    await expect(page.getByTestId("brief-title")).toHaveText(longDay(w.now));
    await expect(page.getByTestId("brief-kpi-day-value")).toHaveText(gbp(300));
  });

  test("Yesterday shows the final figures of the day before", async ({ page }) => {
    const w = await shared.use(page);
    await openBrief(page);
    await page.getByTestId("brief-day-yesterday").click();

    await expect(page.getByTestId("brief-final-chip")).toHaveText("Final figures");
    await expect(page.getByTestId("brief-live-chip")).toHaveCount(0);
    const yesterday = new Date(Date.parse(`${dayKey(w.now, -1)}T12:00:00Z`));
    await expect(page.getByTestId("brief-title")).toHaveText(`Yesterday, ${longDay(yesterday)}`);
    await expect(page.getByTestId("brief-subline")).toContainText("How yesterday finished");
    await expect(page.getByTestId("brief-kpi-day")).toContainText("Yesterday's profit");
    await expect(page.getByTestId("brief-kpi-day-value")).toHaveText(gbp(100));
    await expect(page.getByTestId("brief-kpi-day-sub")).toContainText("From 1 booking");
    await expect(page.getByTestId("brief-kpi-day-sub")).not.toContainText("so far");
    await expect(page.getByTestId("brief-counts")).toContainText("Yesterday");
    await expect(page.getByTestId("brief-count-bookings-value")).toHaveText("1");
    // The seeded activity all happened just now, so nothing was logged yesterday; no "check in" nudges for a past day.
    await expect(page.getByTestId("brief-feed")).toContainText("Yesterday's activity");
    await expect(page.getByTestId("brief-feed-empty")).toHaveText("Nothing was logged yesterday.");
    await expect(page.locator('[data-testid^="brief-point-checkin:"]')).toHaveCount(0);

    await page.getByTestId("brief-day-today").click();
    await expect(page.getByTestId("brief-live-chip")).toBeVisible();
  });

  test("the All agents table shows each person's counts and late work, sorts, expands and links to the agent", async ({ page }) => {
    const w = await shared.use(page);
    await openBrief(page);
    const ann = w.w.agent.id;

    for (const id of [ann, w.w.agentB.id, w.w.agent2.id, w.w.homeworker.id]) await expect(page.getByTestId(`brief-agent-${id}`), id).toBeVisible();
    await expect(page.getByTestId(`brief-agent-${ann}-bookings`)).toHaveText("1");
    await expect(page.getByTestId(`brief-agent-${ann}-tasks`)).toContainText("1 overdue");
    await expect(page.getByTestId(`brief-agent-${ann}-tickets`)).toContainText("1 overdue");
    await expect(page.getByTestId(`brief-agent-${w.w.agentB.id}-tasks`)).not.toContainText("overdue");
    await expect(page.getByTestId("brief-agents-total")).toContainText("Team total");
    await expect(page.getByTestId("brief-agents-total")).toContainText("late");

    // Expanding lists the overdue items with how late they are.
    await page.getByTestId(`brief-agent-expand-${ann}`).click();
    const late = page.getByTestId(`brief-agent-late-${ann}`);
    await expect(late).toContainText("Ring the Smiths");
    await expect(late).toContainText("3 days late");
    await expect(late).toContainText("Refund query");
    await expect(late).toContainText("5 days late");
    await expect(page.getByTestId(`brief-agent-expand-${w.w.agentB.id}`)).toHaveCount(0);

    // Sorting by name puts the names in order, and a second click reverses them.
    const names = async () => page.locator('[data-testid^="brief-agent-link-"]').allTextContents();
    await page.getByTestId("brief-sort-name").click();
    const asc = await names();
    expect(asc).toEqual([...asc].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    await page.getByTestId("brief-sort-name").click();
    expect(await names()).toEqual([...asc].reverse());

    await page.getByTestId(`brief-agent-link-${ann}`).click();
    await expect(page).toHaveURL(new RegExp(`/agents/${ann}`));
  });

  test("the morning meeting, feed, departures and payments are built from the real figures", async ({ page }) => {
    const w = await shared.use(page);
    await openBrief(page);

    // Morning meeting: one Win per booking today, the overdue balance, the trip that is not ready, Ann's late work.
    const meeting = page.getByTestId("brief-meeting");
    await expect(page.locator('[data-testid^="brief-point-win:"]')).toHaveCount(2);
    await expect(page.getByTestId(`brief-point-win:${w.annToday.bookingId}`)).toContainText(`£240 profit`);
    await expect(page.getByTestId(`brief-point-win:${w.samToday.bookingId}`)).toContainText(`£60 profit`);
    await expect(page.getByTestId(`brief-point-money:${w.annToday.bookingId}`)).toContainText("95 days overdue");
    await expect(page.getByTestId(`brief-point-travel:${w.annToday.bookingId}`)).toContainText("leaves in 3 days with passports, tickets and the balance still missing");
    await expect(page.getByTestId(`brief-point-team:${w.w.agent.id}`)).toContainText("1 overdue task and 1 overdue ticket");
    // Signed in today = no nudge; never signed in and no enquiries yesterday = a nudge.
    await expect(page.getByTestId(`brief-point-checkin:${w.w.agent.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`brief-point-checkin:${w.w.agentB.id}`)).toBeVisible();
    // No target is set, so no Target point and nothing about leads or response times.
    await expect(page.locator('[data-testid^="brief-point-target"]')).toHaveCount(0);
    await expect(meeting).not.toContainText("Leads");
    await expect(page.getByTestId("brief-meeting-progress")).toHaveText(/^0 of \d+ covered$/);

    // Feed: plain-English lines from the activity log.
    await expect(page.getByTestId("brief-feed")).toContainText("Happening now");
    await expect(page.getByTestId("brief-feed").getByTestId("brief-feed-item-booking").first()).toContainText("made a booking");

    // Departures next 7 days: Ann's trip is three days away with all three things missing.
    const day = page.getByTestId(`brief-departure-day-${dayKey(w.now, 3)}`);
    await expect(day).toBeVisible();
    const trip = day.getByTestId(`brief-trip-${w.annToday.bookingId}`);
    await expect(trip.getByTestId("brief-pill-passports")).toHaveText("Passports missing");
    await expect(trip.getByTestId("brief-pill-tickets")).toHaveText("Tickets missing");
    await expect(trip.getByTestId("brief-pill-balance")).toHaveText("Balance due");
    await expect(page.getByTestId(`brief-trip-${w.samToday.bookingId}`)).toHaveCount(0);

    // Payments: counts, not pounds; no reminder button; each row has a Paid button.
    const payments = page.getByTestId("brief-payments");
    await expect(page.getByTestId("brief-payments-sub")).toHaveText(`1 overdue · 1 due by ${shortDay(sundayOf(w.now))}`);
    await expect(page.getByTestId(`brief-payment-due-${w.annToday.bookingId}`)).toHaveText("95 days overdue");
    await expect(page.getByTestId(`brief-payment-due-${w.samToday.bookingId}`)).toHaveText("Due today");
    await expect(page.getByTestId(`brief-paid-${w.annToday.bookingId}`)).toBeVisible();
    await expect(payments).not.toContainText("£");
    await expect(payments).not.toContainText("Send reminder");
    // Balances due later than this Sunday are not on the list.
    await expect(page.getByTestId(`brief-payment-${w.annYesterday.bookingId}`)).toHaveCount(0);
  });

  test("the API narrows by agency, refuses another agency's shop and a bad day or scope", async ({ page }) => {
    const w = await shared.use(page);
    const brief = await fetchBrief(page);
    expect(brief.kpis.day).toEqual({ profit: 300, bookings: 2 });
    expect(brief.scopes.map((s) => s.label)).toContain(w.shop1Name);
    expect(brief.scopes.map((s) => s.label)).toContain(w.shop2Name);
    expect(brief.scopes.map((s) => s.label)).toContain("Homeworkers");

    const foreign = await page.request.get(`/api/v2/daily-brief?day=today&scope=branch:${w.w.foreign.branchId}`);
    expect(foreign.status(), await foreign.text()).toBe(404);
    const homeworkerBranch = await page.request.get(`/api/v2/daily-brief?day=today&scope=branch:${w.w.homeworker.branchId}`);
    expect(homeworkerBranch.status(), await homeworkerBranch.text()).toBe(404);
    expect((await page.request.get("/api/v2/daily-brief?day=tomorrow")).status()).toBe(400);
    expect((await page.request.get("/api/v2/daily-brief?scope=everything")).status()).toBe(400);
    expect((await page.request.get("/api/v2/daily-brief?scope=branch:not-a-uuid")).status()).toBe(400);
  });
});
