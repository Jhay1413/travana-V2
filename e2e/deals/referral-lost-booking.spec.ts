/**
 * Referral rewards and LOST bookings. Marking a booking LOST voids a PENDING reward; setting it back to BOOKED re-opens it as
 * PENDING (never a duplicate); a reward that is IN_WALLET or PAID is left exactly as it is both ways.
 *
 * Set-up: client A referred client B (B.referredByClientId = A); B's booking creates A's reward (PENDING, 10 percent of the
 * 200 package commission by default). Reads go through the staff referral API for the referrer and the database.
 *
 * Not covered: the referrer's customer-portal wallet screen (the portal specs own that screen).
 */
import { apiCreateClient, dataOf, dbBookingFor, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { bookedDeal, boardWorld, type BoardWorld } from "../helpers/pipeline";
import { queryRows } from "../helpers/seed";

test.describe.configure({ timeout: 120_000 });

interface World {
  w: BoardWorld;
  referredId: string;
  bookingId: string;
  transactionId: string;
}

async function seed(page: import("@playwright/test").Page): Promise<World> {
  const w = await boardWorld(page);
  const referred = await apiCreateClient(page.request);
  await queryRows(`update client_table set "referredByClientId" = $1 where id = $2`, [w.clientId, referred.id]);
  const d = await bookedDeal(page.request, w, { title: "Referred booking", package_commission: "200.00", sales_price: "2400" }, referred.id);
  const b = await dbBookingFor(d.transactionId);
  return { w, referredId: referred.id, bookingId: b.id, transactionId: d.transactionId };
}

async function reward(transactionId: string) {
  const rows = await queryRows<{ status: string; commission: string | null; n: string }>(
    `select "referralStatus"::text as status, commission, (select count(*) from referral where "transactionId" = $1)::text as n from referral where "transactionId" = $1`,
    [transactionId],
  );
  return rows[0];
}

const setStatus = (page: import("@playwright/test").Page, bookingId: string, booking_status: string) =>
  page.request.patch(`/api/v2/bookings/${bookingId}`, { data: { booking_status } });

test.describe("referral rewards follow the booking's LOST status", () => {
  test("a PENDING reward is voided when the booking is lost, and re-opened as PENDING (one row) when it is booked again", { tag: "@smoke" }, async ({ page }) => {
    const s = await seed(page);
    expect(await reward(s.transactionId)).toMatchObject({ status: "PENDING", n: "1" });

    const lost = await setStatus(page, s.bookingId, "LOST");
    expect(lost.status(), await lost.text()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "VOIDED", n: "1" });

    // The referrer's staff-side list shows it as voided, not pending.
    await signIn(page, s.w.agency.adminEmail);
    const listed = await dataOf<Array<{ referralStatus: string }>>(await page.request.get(`/api/v2/referrals/client/${s.w.clientId}`));
    expect(listed.map((r) => r.referralStatus)).toEqual(["VOIDED"]);

    await signIn(page, s.w.agency.agentEmail);
    const back = await setStatus(page, s.bookingId, "BOOKED");
    expect(back.status(), await back.text()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "PENDING", commission: "200.00", n: "1" });
    // Losing it twice in a row does not change a thing the second time.
    await setStatus(page, s.bookingId, "LOST");
    await setStatus(page, s.bookingId, "LOST");
    expect(await reward(s.transactionId)).toMatchObject({ status: "VOIDED", n: "1" });
  });

  test("losing the booking and clearing its status (null) re-opens the voided reward the same way booking it again does", async ({ page }) => {
    const s = await seed(page);
    expect((await setStatus(page, s.bookingId, "LOST")).status()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "VOIDED" });
    const cleared = await page.request.patch(`/api/v2/bookings/${s.bookingId}`, { data: { booking_status: null } });
    expect(cleared.status(), await cleared.text()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "PENDING", n: "1" });
  });

  test("a reward an admin voided by hand stays voided after LOST then BOOKED (only rewards voided because the booking was lost come back)", async ({ page }) => {
    const s = await seed(page);
    await signIn(page, s.w.agency.adminEmail);
    const rewardId = (await queryRows<{ id: string }>(`select id from referral where "transactionId" = $1`, [s.transactionId]))[0].id;
    const voided = await page.request.patch(`/api/v2/referrals/${rewardId}/status`, { data: { status: "VOIDED" } });
    expect(voided.status(), await voided.text()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "VOIDED" });
    expect((await setStatus(page, s.bookingId, "LOST")).status()).toBeLessThan(300);
    expect((await setStatus(page, s.bookingId, "BOOKED")).status()).toBeLessThan(300);
    expect(await reward(s.transactionId)).toMatchObject({ status: "VOIDED", n: "1" });
    // No restore marker was written: the hand void was not "voided because the booking was lost".
    const marks = await queryRows<{ action: string }>(`select action from audit_log where action like 'referral.%' and entity_id = $1`, [rewardId]);
    expect(marks.map((m) => m.action)).not.toContain("referral.restore_booking_live");
  });

  for (const status of ["IN_WALLET", "PAID"] as const) {
    test(`a ${status} reward is not changed by losing the booking or by booking it again`, async ({ page }) => {
      const s = await seed(page);
      await queryRows(`update referral set "referralStatus" = $2 where "transactionId" = $1`, [s.transactionId, status]);
      expect((await setStatus(page, s.bookingId, "LOST")).status()).toBeLessThan(300);
      expect(await reward(s.transactionId)).toMatchObject({ status, n: "1" });
      expect((await setStatus(page, s.bookingId, "BOOKED")).status()).toBeLessThan(300);
      expect(await reward(s.transactionId)).toMatchObject({ status, n: "1" });
    });
  }
});
