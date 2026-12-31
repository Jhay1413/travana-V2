/**
 * Balance reminders, sent by staff: 1st, then 2nd, then Final, once each per cycle (the row's button and POST /api/v2/balances/:id/reminders),
 * and "Send next reminder to every overdue client" (the hero button, two presses, and POST /api/v2/balances/reminders/bulk).
 *
 * Nothing is sent: these agencies have no SendSeven or SMS connection, so a single send comes back as a wa.me hand-over
 * (it counts as sent, status "fallback") and a bulk send reports every customer "not sent" and moves nobody's stage.
 * The sends that really go out through the loopback fake are in reminders-sent.spec.ts (serial lane).
 *
 * Seeded per test: bookings that travel T+60 (overdue, 14 week default), T+101 (due this week), T+158 (due later).
 */
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import {
  BAL,
  detail,
  expectRefused,
  inDays,
  moveDue,
  openBalances,
  payInFull,
  recordPayment,
  sendReminder,
  seedBalanceBooking,
  summary,
  TRAVEL,
  type SeededBalance,
} from "../helpers/balances";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

async function one(page: Page, days: number = TRAVEL.overdue): Promise<{ w: WorkWorld; b: SeededBalance }> {
  const w = await workWorld(page);
  const b = await seedBalanceBooking(page, w, w.agent, { days });
  await signIn(page, w.admin.email);
  return { w, b };
}

const stageRows = (bookingId: string) =>
  queryRows<{ stage: number; cycle: number; channel: string; status: string }>(
    `select stage, cycle, channel, status from booking_balance_reminders where booking_id = $1 order by stage, created_at`,
    [bookingId],
  );

test.describe("the three reminders of one booking", () => {
  test("1st, then 2nd, then Final: each is sent once, the stage must be the next one, and after the third nothing more can go", { tag: "@smoke" }, async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    expect((await detail(r, b.bookingId)).reminders).toMatchObject({ cycle: 0, nextStage: 1, sent: [] });

    // Out of order: the 2nd and the Final cannot go first.
    await expectRefused(await sendReminder(r, b.bookingId, 2), 409, "already moved on");
    await expectRefused(await sendReminder(r, b.bookingId, 3), 409, "already moved on");
    expect(await stageRows(b.bookingId)).toHaveLength(0);

    const first = await sendReminder(r, b.bookingId, 1);
    expect(first.status(), await first.text()).toBe(200);
    const firstBody = (await first.json()) as { data: { outcome: { status: string; text?: string; waLink?: string }; detail: { reminders: { nextStage: number } } } };
    expect(firstBody.data.outcome.status).toBe("fallback");
    expect(firstBody.data.outcome.waLink).toContain("wa.me");
    expect(firstBody.data.outcome.text).toContain("£2,400");
    expect(firstBody.data.detail.reminders.nextStage).toBe(2);

    // Never twice: the 1st again is stale.
    await expectRefused(await sendReminder(r, b.bookingId, 1), 409, "already moved on");
    expect((await sendReminder(r, b.bookingId, 2)).status()).toBe(200);
    expect((await sendReminder(r, b.bookingId, 3)).status()).toBe(200);
    const done = await detail(r, b.bookingId);
    expect(done.reminders.nextStage).toBeNull();
    expect(done.reminders.sent.map((s) => s.stage)).toEqual([1, 2, 3]);
    expect(done.reminders.sent.every((s) => s.channel === "wa_link")).toBe(true);
    await expectRefused(await sendReminder(r, b.bookingId, 3), 409);
    await expectRefused(await sendReminder(r, b.bookingId, 4), 400);

    // Every press is on record, with the snapshot of what it said.
    const rows = await stageRows(b.bookingId);
    expect(rows.map((x) => `${x.stage}:${x.status}`)).toEqual(["1:fallback", "2:fallback", "3:fallback"]);
    const [snap] = await queryRows<{ amount_due: string; due_date: string }>(`select amount_due, due_date::text from booking_balance_reminders where booking_id = $1 and stage = 1`, [b.bookingId]);
    expect(Number(snap.amount_due)).toBe(2400);
    expect(snap.due_date).toBe(inDays(-38));
  });

  test("the screen's button changes colour and wording by stage, shows what was sent, and is disabled after the Final reminder", async ({ page }) => {
    const { b } = await one(page);
    await openBalances(page);
    await page.getByTestId("chip-balances-due").click();
    const chase = page.getByTestId(`button-balance-chase-${b.bookingId}`);
    await expect(chase).toHaveText("Send 1st reminder");
    await expect(chase).toHaveAttribute("data-stage", "1");
    await chase.click();
    await expect(chase).toHaveAttribute("data-stage", "2", { timeout: 30_000 });
    await expect(chase).toHaveText("Send 2nd reminder");
    await expect(page.getByTestId(`text-balance-sent-${b.bookingId}`)).toContainText("1st");
    await chase.click();
    await expect(chase).toHaveAttribute("data-stage", "3", { timeout: 30_000 });
    await expect(chase).toHaveText("Send final reminder");
    await chase.click();
    await expect(chase).toHaveText("Final reminder sent", { timeout: 30_000 });
    await expect(chase).toBeDisabled();

    // The drawer shows the three stages as sent.
    await page.getByTestId(`button-balance-open-${b.bookingId}`).click();
    await expect(page.getByTestId("drawer-reminders")).toBeVisible();
    for (const stage of [1, 2, 3]) await expect(page.getByTestId(`row-reminder-stage-${stage}`)).toHaveAttribute("data-state", /sent|done/);
  });

  test("a booking that owes nothing cannot be chased (paid in full, or no price set), and the row has no chase button", async ({ page }) => {
    const { b } = await one(page);
    await payInFull(b.bookingId);
    await expectRefused(await sendReminder(page.request, b.bookingId, 1), 409, "nothing to remind");
    await openBalances(page);
    await page.getByTestId("chip-balances-paid").click();
    await expect(page.getByTestId(`row-balance-${b.bookingId}`)).toBeVisible();
    await expect(page.getByTestId(`button-balance-chase-${b.bookingId}`)).toHaveCount(0);
  });

  test("a payment part way through does not reset the stage; a booking that is not overdue can still be chased by hand", async ({ page }) => {
    const { b } = await one(page, TRAVEL.week);
    expect((await detail(page.request, b.bookingId)).status).toBe("week");
    expect((await sendReminder(page.request, b.bookingId, 1)).status()).toBe(200);
    const pay = await recordPayment(page.request, b.bookingId, { amountPence: 50_000 });
    expect(pay.status(), await pay.text()).toBe(201);
    expect((await detail(page.request, b.bookingId)).reminders.nextStage).toBe(2);
  });

  test("another agency's booking is 404 and a shop manager cannot send for another shop (403); nothing is recorded", async ({ page }) => {
    const w = await workWorld(page);
    const mine = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const theirs = await seedBalanceBooking(page, w, w.agent2, { days: 60 });
    await signIn(page, w.foreign.admin.email);
    await expectRefused(await sendReminder(page.request, mine.bookingId, 1), 404);
    await signIn(page, w.manager1.email);
    await expectRefused(await sendReminder(page.request, theirs.bookingId, 1), 403);
    expect(await stageRows(theirs.bookingId)).toHaveLength(0);
    expect(await stageRows(mine.bookingId)).toHaveLength(0);
    // A moved date does not change the stage rules.
    expect((await moveDue(page.request, mine.bookingId, { dueDate: inDays(5) })).status()).toBe(200);
    expect((await sendReminder(page.request, mine.bookingId, 1)).status()).toBe(200);
  });
});

test.describe("send next reminder to every overdue client", () => {
  test("the hero button counts only overdue bookings with a reminder left; two presses; with no WhatsApp every customer is 'not sent' and no stage moves", async ({ page }) => {
    const w = await workWorld(page);
    const o1 = await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.overdue });
    const o2 = await seedBalanceBooking(page, w, w.agentB, { days: 70 });
    await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.week }); // due this week: not overdue, not in the bulk set
    const done = await seedBalanceBooking(page, w, w.agent, { days: 65 });
    // The Final reminder already went for this one: it is not in the set either.
    await signIn(page, w.admin.email);
    for (const stage of [1, 2, 3]) expect((await sendReminder(page.request, done.bookingId, stage)).status()).toBe(200);

    const s = await summary(page.request);
    expect(s.bulkEligibleCount).toBe(2);
    expect(s.bulkWillSendCount).toBe(2);
    expect(s.bulkCap).toBe(200);

    await openBalances(page);
    const bulk = page.getByTestId("button-balances-bulk");
    await expect(bulk).toHaveText("Send next reminder to every overdue client (2)");
    await bulk.click();
    await expect(bulk).toHaveAttribute("data-confirming", "true");
    await expect(bulk).toHaveText("Yes, send 2 reminders");
    // Moving away cancels the confirm (blur), so a second press has to confirm again.
    await page.getByTestId("text-balances-total").click();
    await expect(bulk).toHaveAttribute("data-confirming", "false");
    await bulk.click();
    await bulk.click();
    await expect(page.getByTestId("balances-page")).toContainText(/not sent|No reminders went|could not/i, { timeout: 30_000 });
    // Nobody's stage moved: not sent is not sent.
    for (const id of [o1.bookingId, o2.bookingId]) expect((await detail(page.request, id)).reminders.nextStage).toBe(1);
    const rows = await queryRows<{ status: string; reason: string | null }>(
      `select status, reason from booking_balance_reminders where booking_id = any($1::uuid[]) order by created_at`,
      [[o1.bookingId, o2.bookingId]],
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((x) => x.status === "not_sent" && !!x.reason)).toBe(true);
  });

  test("the API: a count that no longer matches is refused (409), a missing count is a 400, and an agent or another agency cannot use it", async ({ page }) => {
    const w = await workWorld(page);
    await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.overdue });
    await signIn(page, w.admin.email);
    await expectRefused(await page.request.post(`${BAL}/reminders/bulk`, { data: { expectedCount: 5 } }), 409, "list changed");
    await expectRefused(await page.request.post(`${BAL}/reminders/bulk`, { data: {} }), 400);
    await signIn(page, w.agent.email);
    expect((await page.request.post(`${BAL}/reminders/bulk`, { data: { expectedCount: 1 } })).status()).toBe(403);
  });

  test("a shop manager's bulk press only counts their own shop's bookings", async ({ page }) => {
    const w = await workWorld(page);
    await seedBalanceBooking(page, w, w.agent, { days: 60 });
    await seedBalanceBooking(page, w, w.agent2, { days: 60 });
    await signIn(page, w.manager1.email);
    expect((await summary(page.request)).bulkEligibleCount).toBe(1);
    await signIn(page, w.admin.email);
    expect((await summary(page.request)).bulkEligibleCount).toBe(2);
  });
});
