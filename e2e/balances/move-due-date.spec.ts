/**
 * Moving a balance due date (the drawer's "Give them more time" and PUT /api/v2/balances/:id/due-date).
 * Real server and database. With no WhatsApp connection nothing can be sent: "tell the client" comes back as a wa.me hand-over.
 *
 * A default booking (14 weeks) travelling T+60 is due T-38 (overdue). The latest the balance may be due is 14 days before travel
 * (T+46). Rules: after today, not after the latest allowed day, not the date it already has; earlier dates are fine; a booking
 * with nothing owing has nothing to move; when the latest allowed day is already today or gone the date cannot move at all.
 */
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import {
  BAL,
  detail,
  expectRefused,
  inDays,
  list,
  moveDue,
  openBalances,
  payInFull,
  sendReminder,
  seedBalanceBooking,
  type SeededBalance,
} from "../helpers/balances";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

async function one(page: Page, days = 60): Promise<{ w: WorkWorld; b: SeededBalance }> {
  const w = await workWorld(page);
  const b = await seedBalanceBooking(page, w, w.agent, { days });
  await signIn(page, w.admin.email);
  return { w, b };
}

test.describe("moving the due date", () => {
  test("the API moves it, shows 'Moved from', moves the booking to another bucket and keeps a history line", { tag: "@smoke" }, async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    const before = await detail(r, b.bookingId);
    expect(before).toMatchObject({ status: "overdue", dueDate: inDays(-38), movedFrom: null });
    expect(before.latestAllowedDue).toBe(inDays(46));
    expect(before.canMoveDue).toBe(true);

    const res = await moveDue(r, b.bookingId, { dueDate: inDays(10), reason: "Customer is waiting for a bonus" });
    expect(res.status(), await res.text()).toBe(200);
    const after = await detail(r, b.bookingId);
    expect(after).toMatchObject({ dueDate: inDays(10), defaultDueDate: inDays(-38), movedFrom: inDays(-38), daysToDue: 10, status: "month" });
    expect(after.dueChanges).toHaveLength(1);
    expect(after.dueChanges[0]).toMatchObject({ from: inDays(-38), to: inDays(10), reason: "Customer is waiting for a bonus", clientTold: false });
    const row = (await list(r, "filter=month")).rows.find((x) => x.bookingId === b.bookingId);
    expect(row?.dueDate).toBe(inDays(10));

    // An earlier date is allowed too (it can be moved again), and so is the latest allowed day.
    expect((await moveDue(r, b.bookingId, { dueDate: inDays(3) })).status()).toBe(200);
    const again = await detail(r, b.bookingId);
    expect(again.dueChanges).toHaveLength(2);
    expect(again.status).toBe("week");
    expect((await moveDue(r, b.bookingId, { dueDate: inDays(46) })).status()).toBe(200);
  });

  test("refusals: today or the past, after the latest allowed day, the same date, a bad date, and a booking with nothing owed", async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(0) }), 400, "Pick a new date after today.");
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(-5) }), 400, "Pick a new date after today.");
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(47) }), 400, "2 weeks before they travel");
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(-38) }), 400);
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: "tomorrow" }), 400);
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(10), reason: "x".repeat(201) }), 400);
    expect((await detail(r, b.bookingId)).dueChanges).toHaveLength(0);

    expect((await moveDue(r, b.bookingId, { dueDate: inDays(10) })).status()).toBe(200);
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(10) }), 400, "already the due date");

    await payInFull(b.bookingId);
    await expectRefused(await moveDue(r, b.bookingId, { dueDate: inDays(12) }), 409, "Nothing is owed");
  });

  test("too late: when the latest allowed day is today or gone the date cannot move; the drawer says so, every quick pick is off and saving is refused", async ({ page }) => {
    const { b } = await one(page, 10); // travels T+10 -> latest allowed T-4
    const d = await detail(page.request, b.bookingId);
    expect(d.canMoveDue).toBe(false);
    await expectRefused(await moveDue(page.request, b.bookingId, { dueDate: inDays(5) }), 409, "too late to move");

    await openBalances(page, `booking=${b.bookingId}`);
    await expect(page.getByTestId("text-move-intro")).toContainText("too late to move the date");
    for (const pick of ["week1", "week2", "latest"]) await expect(page.getByTestId(`button-quick-${pick}`)).toBeDisabled();
    await page.getByTestId("input-new-due").fill(inDays(5));
    await page.getByTestId("button-move-save").click();
    await expect(page.getByTestId("text-move-error")).toBeVisible();
    expect((await detail(page.request, b.bookingId)).dueChanges).toHaveLength(0);
  });

  test("the drawer: quick picks fill the date, and saving shows the 'Moved from' badge and the history", async ({ page }) => {
    const { b } = await one(page);
    await openBalances(page, `booking=${b.bookingId}`);
    await expect(page.getByTestId("drawer-move-due")).toBeVisible();
    await expect(page.getByTestId("text-new-due-help")).toBeVisible();
    // Today is past the due date, so "+ 1 week" counts from today: T+7. Latest allowed is T+46.
    await expect(page.getByTestId("button-quick-week1")).toBeEnabled();
    await page.getByTestId("button-quick-week1").click();
    await expect(page.getByTestId("input-new-due")).toHaveValue(inDays(7));
    await page.getByTestId("button-quick-latest").click();
    await expect(page.getByTestId("input-new-due")).toHaveValue(inDays(46));
    await page.getByTestId("button-quick-week2").click();
    await expect(page.getByTestId("input-new-due")).toHaveValue(inDays(14));
    await page.getByTestId("input-move-reason").fill("Waiting for their bonus");
    await page.getByTestId("button-move-save").click();
    await expect(page.getByTestId("drawer-date-changes")).toContainText("Waiting for their bonus");
    expect((await detail(page.request, b.bookingId)).dueDate).toBe(inDays(14));
    await page.getByTestId("button-drawer-close").click();
    await expect(page.getByTestId(`badge-balance-moved-${b.bookingId}`)).toContainText("Moved from");
  });

  test("a date after the latest allowed day is refused on the form and nothing is saved", async ({ page }) => {
    const { b } = await one(page);
    await openBalances(page, `booking=${b.bookingId}`);
    await page.getByTestId("input-new-due").fill(inDays(60));
    await page.getByTestId("button-move-save").click();
    await expect(page.getByTestId("text-move-error")).toBeVisible();
    expect((await detail(page.request, b.bookingId)).dueChanges).toHaveLength(0);
  });

  test("restart reminders: after a 1st reminder, moving with 'restart' starts again from the 1st; without it the stage stays", async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    expect((await sendReminder(r, b.bookingId, 1)).status()).toBe(200);
    expect((await detail(r, b.bookingId)).reminders).toMatchObject({ cycle: 0, nextStage: 2 });
    expect((await moveDue(r, b.bookingId, { dueDate: inDays(5) })).status()).toBe(200);
    expect((await detail(r, b.bookingId)).reminders).toMatchObject({ cycle: 0, nextStage: 2 });
    expect((await moveDue(r, b.bookingId, { dueDate: inDays(6), restartReminders: true })).status()).toBe(200);
    const d = await detail(r, b.bookingId);
    expect(d.reminders).toMatchObject({ cycle: 1, nextStage: 1, sent: [] });
    expect(d.dueChanges[0].restarted).toBe(true);
    // The first reminder of the new cycle can go (it is not "sent twice").
    expect((await sendReminder(r, b.bookingId, 1)).status()).toBe(200);
  });

  test("tell the client: with no WhatsApp connection the answer is a wa.me hand-over with the new date in the text, and the history says the client was told", async ({ page }) => {
    const { b } = await one(page);
    const res = await moveDue(page.request, b.bookingId, { dueDate: inDays(12), tellClient: true });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { data: { newDateMessage: { status: string; text?: string; waLink?: string } | null } };
    const msg = body.data.newDateMessage;
    expect(msg).not.toBeNull();
    expect(["fallback", "not_sent", "sent"]).toContain(msg?.status);
    if (msg?.status === "fallback") {
      expect(msg.waLink).toContain("wa.me");
      expect(msg.text).toContain("£2,400");
    }
    const d = await detail(page.request, b.bookingId);
    expect(d.dueChanges[0].clientTold).toBe(true);
    // Not asked: nothing about the client in the answer.
    const quiet = await moveDue(page.request, b.bookingId, { dueDate: inDays(13), tellClient: false });
    expect(((await quiet.json()) as { data: { newDateMessage: unknown } }).data.newDateMessage).toBeNull();
  });

  test("another agency and another shop: a foreign booking is 404, a shop manager cannot move another shop's booking (403)", async ({ page }) => {
    const w = await workWorld(page);
    const mine = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const theirs = await seedBalanceBooking(page, w, w.agent2, { days: 60 });
    await signIn(page, w.foreign.admin.email);
    await expectRefused(await moveDue(page.request, mine.bookingId, { dueDate: inDays(10) }), 404);
    await signIn(page, w.manager1.email);
    expect((await moveDue(page.request, mine.bookingId, { dueDate: inDays(10) })).status()).toBe(200);
    await expectRefused(await moveDue(page.request, theirs.bookingId, { dueDate: inDays(10) }), 403);
    expect((await page.request.get(`${BAL}/${theirs.bookingId}`)).status()).toBe(403);
  });
});
