/**
 * Homeworker statements and lost / cancelled bookings. A LOST booking adds nothing and is listed under "Lost or cancelled –
 * not paid"; the totals leave it out on the admin's view and on the homeworker's own page. A finalised month keeps its stored
 * figures when a booking in it is later marked LOST, and the amber banner explains why the live figures differ.
 *
 * Seeded by hand: share 70%; a live booking of 100 and a booking of 40 that is then marked LOST.
 *   gross 100.00, homeworker share 70.00, agency share 30.00, 1 booking; the excluded row shows 40.00.
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { queryRows } from "../helpers/seed";
import { seedBooking, workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

async function seedHomeworkerMonth(page: Page, createdAt: Date): Promise<{ w: WorkWorld; liveId: string; lostId: string }> {
  const w = await workWorld(page);
  await queryRows(`update branches set profit_share_percent = '70.00' where id = $1`, [w.homeworker.branchId]);
  await signIn(page, w.homeworker.email);
  const client = await apiCreateClient(page.request);
  const bw = { agency: w.agency, userId: w.homeworker.id, clientId: client.id, clientSurname: client.surename };
  const live = await seedBooking(page.request, bw, { title: "Live homeworker booking", packageCommission: 100, createdAt, clientId: client.id });
  const lost = await seedBooking(page.request, bw, { title: "Soon lost", packageCommission: 40, createdAt, clientId: client.id });
  await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [lost.bookingId]);
  return { w, liveId: live.bookingId, lostId: lost.bookingId };
}

async function openAdminStatement(page: Page, w: WorkWorld): Promise<void> {
  await signIn(page, w.admin.email);
  await page.goto("/agency/homeworkers");
  await page.getByTestId(`button-statement-homeworker-${w.homeworker.branchId}`).click();
  await expect(page.getByTestId("statement-summary")).toBeVisible();
}

test.describe("homeworker statement and lost bookings", () => {
  test("admin view: the lost booking is listed under 'Lost or cancelled – not paid' and left out of the totals", { tag: "@smoke" }, async ({ page }) => {
    const { w, liveId, lostId } = await seedHomeworkerMonth(page, new Date());
    await openAdminStatement(page, w);
    await expect(page.getByTestId("stat-gross")).toHaveText("£100.00");
    await expect(page.getByTestId("stat-homeworker-share")).toHaveText("£70.00");
    await expect(page.getByTestId("stat-org-share")).toHaveText("£30.00");
    await expect(page.getByTestId("stat-booking-count")).toHaveText("1");
    await expect(page.getByTestId(`row-statement-booking-${liveId}`)).toBeVisible();
    await expect(page.getByTestId(`row-statement-booking-${lostId}`)).toHaveCount(0);
    const excluded = page.getByTestId("statement-excluded");
    await expect(excluded).toContainText("Lost or cancelled – not paid");
    await expect(page.getByTestId(`row-statement-excluded-${lostId}`)).toContainText("Lost – not counted");
    await expect(page.getByTestId(`row-statement-excluded-${lostId}`)).toContainText("£40.00");
    await expect(page.getByTestId("badge-statement-finalised")).toHaveCount(0);
    await expect(page.getByTestId("banner-statement-drift")).toHaveCount(0);
  });

  test("the homeworker's own statement shows the same figures and the same excluded row", async ({ page }) => {
    const { w, lostId } = await seedHomeworkerMonth(page, new Date());
    await signIn(page, w.homeworker.email);
    await page.goto("/my-statement");
    await expect(page.getByTestId("statement-summary")).toBeVisible();
    await expect(page.getByTestId("stat-gross")).toHaveText("£100.00");
    await expect(page.getByTestId("stat-homeworker-share")).toHaveText("£70.00");
    await expect(page.getByTestId("stat-booking-count")).toHaveText("1");
    await expect(page.getByTestId(`row-statement-excluded-${lostId}`)).toContainText("£40.00");
  });

  test("a finalised month keeps its figures when a booking is later marked LOST, and the banner explains the difference", async ({ page }) => {
    // Last month, mid-month, so it is a whole finished month.
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10, 12));
    const w = await workWorld(page);
    await queryRows(`update branches set profit_share_percent = '70.00' where id = $1`, [w.homeworker.branchId]);
    await signIn(page, w.homeworker.email);
    const client = await apiCreateClient(page.request);
    const bw = { agency: w.agency, userId: w.homeworker.id, clientId: client.id, clientSurname: client.surename };
    await seedBooking(page.request, bw, { title: "Kept", packageCommission: 100, createdAt: lastMonth, clientId: client.id });
    const later = await seedBooking(page.request, bw, { title: "Lost after finalising", packageCommission: 50, createdAt: lastMonth, clientId: client.id });

    // Finalise last month as the admin (150 gross), then lose the second booking.
    await signIn(page, w.admin.email);
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
    await dataOf(await page.request.post(`/api/v2/homeworkers/${w.homeworker.branchId}/statement/finalise`, { data: { from, to } }));
    await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [later.bookingId]);

    await page.goto("/agency/homeworkers");
    await page.getByTestId(`button-statement-homeworker-${w.homeworker.branchId}`).click();
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.getByTestId("badge-statement-finalised")).toBeVisible();
    await expect(page.getByTestId("stat-gross")).toHaveText("£150.00"); // the stored figure
    await expect(page.getByTestId("stat-homeworker-share")).toHaveText("£105.00");
    const banner = page.getByTestId("banner-statement-drift");
    await expect(banner).toContainText("may be because a booking in this period was lost or cancelled after the statement was finalised");
    await expect(banner).toContainText("£100.00"); // live gross
    await expect(banner).toContainText("The finalised figures are unchanged.");
    await expect(page.getByTestId(`row-statement-excluded-${later.bookingId}`)).toContainText("£50.00");
  });
});
