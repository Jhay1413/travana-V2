/**
 * What changes data on the Daily Brief: the shared morning-meeting ticks, the Paid button, and the lost-deal count.
 *
 * Covered: a talking point ticked by one owner shows ticked for a second owner of the same agency (with who covered it) and
 * unticking deletes the row, another agency is not touched; Paid sets the same Fully paid tick as the Departures page, the row
 * leaves the list and the feed says so; a deal marked lost (an enquiry and a quote) shows in Lost deals and the feed once,
 * is stamped lost_at, and restoring it clears the stamp and the count.
 */
import { apiCreateClient, signIn } from "../helpers/deals";
import { bookAs, dayKey, fetchBrief, gbp } from "../helpers/daily-brief";
import { expect, test } from "../helpers/fixtures";
import { enquiryDeal, markLost, quoteDeal } from "../helpers/pipeline";
import { queryRows, seedMember } from "../helpers/seed";
import { workWorld } from "../helpers/work";

async function openBrief(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/agency/daily-brief");
  await expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 90_000 });
}

test.describe("the shared morning meeting", () => {
  test("a tick by one owner shows for the other owner of the agency, and unticking removes it", async ({ page, browser, baseURL }) => {
    const w = await workWorld(page);
    const now = new Date();
    const win = await bookAs(page, w, w.agent, { title: "Meeting trip", pkg: 150, at: now, travelDate: dayKey(now, 40) });
    const key = `win:${win.bookingId}`;
    const second = await seedMember({ orgId: w.agency.orgId, branchId: w.agency.branchId, orgRole: "org_admin", firstName: "Ora", lastName: "Second" });

    await signIn(page, w.admin.email);
    await openBrief(page);
    const point = page.getByTestId(`brief-point-${key}`);
    await expect(point).toContainText("£150 profit");
    await expect(page.getByTestId(`brief-tick-${key}`)).not.toBeChecked();
    const total = Number((await page.getByTestId("brief-meeting-progress").innerText()).match(/of (\d+)/)?.[1]);
    await page.getByTestId(`brief-tick-${key}`).check();
    await expect(page.getByTestId("brief-meeting-progress")).toHaveText(`1 of ${total} covered`);

    // Saved once for the agency and day, stamped with who ticked it.
    await expect.poll(async () => (await queryRows(`select 1 from daily_brief_meeting_ticks where org_id = $1 and point_key = $2`, [w.agency.orgId, key])).length).toBe(1);
    const [row] = await queryRows<{ brief_date: string; ticked_by: string }>(`select brief_date::text as brief_date, ticked_by from daily_brief_meeting_ticks where org_id = $1 and point_key = $2`, [w.agency.orgId, key]);
    expect(row).toMatchObject({ brief_date: dayKey(now, 0), ticked_by: w.admin.id });

    // The second owner, in their own browser, sees it ticked and who covered it.
    const ctx = await browser.newContext({ baseURL: baseURL ?? undefined });
    try {
      const other = await ctx.newPage();
      await signIn(other, second.email);
      await openBrief(other);
      await expect(other.getByTestId(`brief-tick-${key}`)).toBeChecked();
      await expect(other.getByTestId(`brief-point-${key}`)).toContainText("Covered by Olive Owner");
      await expect(other.getByTestId("brief-meeting-progress")).toHaveText(`1 of ${total} covered`);

      // They untick it: the row is gone, and the first owner sees that on the next read.
      await other.getByTestId(`brief-tick-${key}`).uncheck();
      await expect.poll(async () => (await queryRows(`select 1 from daily_brief_meeting_ticks where org_id = $1 and point_key = $2`, [w.agency.orgId, key])).length).toBe(0);
    } finally {
      await ctx.close();
    }
    await page.reload();
    await expect(page.getByTestId(`brief-tick-${key}`)).not.toBeChecked();
    const mine = await fetchBrief(page);
    expect(mine.meeting.points.find((p) => p.key === key)).toMatchObject({ ticked: false, tickedByName: null });
  });

  test("ticks belong to the agency: another agency's owner does not see them and cannot undo them", async ({ page }) => {
    const w = await workWorld(page);
    const now = new Date();
    const win = await bookAs(page, w, w.agent, { title: "Isolated trip", pkg: 150, at: now, travelDate: dayKey(now, 40) });
    const key = `win:${win.bookingId}`;
    await signIn(page, w.admin.email);
    expect((await page.request.put(`/api/v2/daily-brief/meeting/${encodeURIComponent(key)}`, { data: { date: dayKey(now, 0), ticked: true } })).status()).toBe(200);

    await signIn(page, w.foreign.admin.email);
    const foreign = await fetchBrief(page);
    expect(foreign.meeting.points.some((p) => p.key === key)).toBe(false);
    // Their "untick" of the same key touches only their own agency.
    expect((await page.request.put(`/api/v2/daily-brief/meeting/${encodeURIComponent(key)}`, { data: { date: dayKey(now, 0), ticked: false } })).status()).toBe(200);
    const rows = await queryRows<{ org_id: string }>(`select org_id from daily_brief_meeting_ticks where point_key = $1`, [key]);
    expect(rows).toEqual([{ org_id: w.agency.orgId }]);

    // Only today and yesterday can be ticked.
    await signIn(page, w.admin.email);
    const old = await page.request.put(`/api/v2/daily-brief/meeting/target`, { data: { date: dayKey(now, -5), ticked: true } });
    expect(old.status(), await old.text()).toBe(400);
  });
});

test.describe("Paid on the payments card", () => {
  test("'Record payment' opens that booking's drawer on Balances; recording the full balance takes the row off the list and shows in the feed", async ({ page }) => {
    const w = await workWorld(page);
    const now = new Date();
    const b = await bookAs(page, w, w.agent, { title: "Chase me", pkg: 120, at: now, travelDate: dayKey(now, 3) });
    await signIn(page, w.admin.email);
    await openBrief(page);

    await expect(page.getByTestId(`brief-payment-${b.bookingId}`)).toBeVisible();
    await expect(page.getByTestId("brief-payments-sub")).toContainText("1 overdue");
    // The button is a link to the booking's drawer on Balances; nothing is ticked from the brief any more.
    await expect(page.getByTestId(`brief-paid-${b.bookingId}`)).toHaveText(/Record payment/);
    await expect(page.getByTestId(`brief-paid-${b.bookingId}`)).toHaveAttribute("href", `/agency/balances?booking=${b.bookingId}`);
    await page.getByTestId(`brief-paid-${b.bookingId}`).click();
    await expect(page).toHaveURL(new RegExp(`/agency/balances\\?booking=${b.bookingId}`));
    await expect(page.getByTestId("balance-drawer")).toBeVisible({ timeout: 90_000 });
    const saved = page.waitForResponse((r) => r.url().includes(`/api/v2/balances/${b.bookingId}/payments`) && r.request().method() === "POST");
    await page.getByTestId("button-payment-save").click(); // the amount starts as the full balance
    expect((await saved).status()).toBe(201);
    // No tick is written: the money is a payment row.
    expect(await queryRows(`select 1 from booking_payments where booking_id = $1 and deleted_at is null`, [b.bookingId])).toHaveLength(1);
    expect(await queryRows(`select 1 from booking_departure_checks where booking_id = $1 and fully_paid`, [b.bookingId])).toHaveLength(0);

    await openBrief(page);
    await expect(page.getByTestId(`brief-payment-${b.bookingId}`)).toHaveCount(0);
    await expect(page.getByTestId("brief-payments-empty")).toHaveText("Nothing left to chase this week.");
    await expect(page.getByTestId("brief-payments-sub")).toHaveText(/^0 overdue · 0 due by /);
    // The trip no longer shows "Balance due".
    await expect(page.getByTestId(`brief-trip-${b.bookingId}`).getByTestId("brief-pill-balance")).toHaveCount(0);
    // The feed notes who recorded it, and it is the same on a fresh read.
    await expect(page.getByTestId("brief-feed").getByTestId("brief-feed-item-payment")).toContainText("recorded a payment");
    await page.reload();
    await expect(page.getByTestId("brief-payments-empty")).toBeVisible();
    const brief = await fetchBrief(page);
    expect(brief.payments).toMatchObject({ overdue: 0, dueByWeekEnd: 0, rows: [] });
  });
});

test.describe("Lost deals", () => {
  test("a deal marked lost is counted and logged once, stamped lost_at, and restoring it clears all three", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);
    const world = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
    const quote = await quoteDeal(page.request, world);
    const enquiry = await enquiryDeal(page.request, world);
    await markLost(page.request, quote.transactionId);
    await markLost(page.request, enquiry.transactionId);
    // Marking the same deal lost again does not count it twice.
    await markLost(page.request, quote.transactionId);

    await signIn(page, w.admin.email);
    await openBrief(page);
    await expect(page.getByTestId("brief-count-lost-value")).toHaveText("2");
    await expect(page.getByTestId(`brief-agent-${w.agent.id}-lost`)).toHaveText("2");
    await expect(page.getByTestId("brief-feed").getByTestId("brief-feed-item-lost")).toHaveCount(2);
    await expect(page.getByTestId("brief-feed").getByTestId("brief-feed-item-lost").first()).toContainText("marked a deal as lost");

    const [q] = await queryRows<{ lost_at: string | null }>(`select lost_at::text as lost_at from quote_table where transaction_id = $1`, [quote.transactionId]);
    const [e] = await queryRows<{ lost_at: string | null }>(`select lost_at::text as lost_at from enquiry_table where transaction_id = $1`, [enquiry.transactionId]);
    expect(q.lost_at).not.toBeNull();
    expect(e.lost_at).not.toBeNull();

    // A shop view shows its own share of the agency.
    await page.getByTestId(`brief-scope-branch:${w.branch2Id}`).click();
    await expect(page.getByTestId("brief-count-lost-sub")).toHaveText("0 of 2 across the agency");
    await expect(page.getByTestId("brief-count-lost-value")).toHaveText("0");

    // Restoring one deal clears its stamp and the count drops to one.
    await signIn(page, w.agent.email);
    await markLost(page.request, enquiry.transactionId, false);
    const [back] = await queryRows<{ lost_at: string | null }>(`select lost_at::text as lost_at from enquiry_table where transaction_id = $1`, [enquiry.transactionId]);
    expect(back.lost_at).toBeNull();
    await signIn(page, w.admin.email);
    const brief = await fetchBrief(page);
    expect(brief.counts.find((c) => c.key === "lost")?.value).toBe(1);
    expect(gbp(brief.kpis.day.profit)).toBe(gbp(0));
  });
});
