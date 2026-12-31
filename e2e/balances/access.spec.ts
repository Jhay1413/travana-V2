/**
 * Who can use Balances, and what each role sees. Real server and database; nothing is sent.
 *
 *  - Owner (org admin) and shop manager: the page and every Balances API; a manager only for their own shop.
 *  - Agent (and every other role): no page and 403 on the Balances APIs, but a read-only "Payments" card on the booking page for
 *    bookings they can read, with no "Manage in Balances" link.
 *  - Another agency: 404 on every booking and payment id.
 *  - "Undo paid mark" (the old Fully paid tick): the owner only.
 *  - The old Departures Balances address redirects to the new page, and Departures lists Tickets only.
 */
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { BAL, detail, expectRefused, insertPayment, inDays, openBalances, recordPayment, seedBalanceBooking, setLegacyPaid } from "../helpers/balances";
import { workWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

test.describe("Balances access", () => {
  test("an agent gets no page and 403 on every Balances API but the read-only payments of a booking they can read", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    const mine = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const other = await seedBalanceBooking(page, w, w.agent2, { days: 60 });
    await insertPayment(mine.bookingId, 100_000);
    await signIn(page, w.agent.email);
    const r = page.request;
    for (const [name, res] of [
      ["summary", await r.get(`${BAL}/summary`)],
      ["list", await r.get(BAL)],
      ["detail", await r.get(`${BAL}/${mine.bookingId}`)],
      ["record", await recordPayment(r, mine.bookingId, { amountPence: 1000 })],
      ["bulk", await r.post(`${BAL}/reminders/bulk`, { data: { expectedCount: 0 } })],
      ["remind", await r.post(`${BAL}/${mine.bookingId}/reminders`, { data: { stage: 1 } })],
      ["move", await r.put(`${BAL}/${mine.bookingId}/due-date`, { data: { dueDate: inDays(10), restartReminders: false, tellClient: false } })],
      ["undo", await r.delete(`${BAL}/${mine.bookingId}/legacy-paid`)],
    ] as const) expect(res.status(), `${name}: ${await res.text()}`).toBe(403);

    // The read-only payments of their own booking.
    const own = await r.get(`${BAL}/bookings/${mine.bookingId}/payments`);
    expect(own.status(), await own.text()).toBe(200);
    const body = (await own.json()) as { data: { totalPence: number; paidPence: number; stillToPayPence: number; payments: unknown[] } };
    expect(body.data).toMatchObject({ totalPence: 240_000, paidPence: 100_000, stillToPayPence: 140_000 });
    expect(body.data.payments).toHaveLength(1);
    // Another shop of the same agency can be read (agents read the whole agency's bookings, as on the booking page); another agency cannot.
    expect((await r.get(`${BAL}/bookings/${other.bookingId}/payments`)).status()).toBe(200);
    await signIn(page, w.foreign.agent.email);
    expect((await page.request.get(`${BAL}/bookings/${mine.bookingId}/payments`)).status()).toBe(404);
    await signIn(page, w.agent.email);

    // The page itself: the agent has no Balances route (and no menu item).
    await page.goto("/agency/balances");
    await expect(page.getByTestId("balances-page")).toHaveCount(0);
  });

  test("the booking page shows an agent a read-only Payments card with no link to manage; an owner gets the link, which opens the drawer", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    await insertPayment(b.bookingId, 100_000);
    const holiday = `/clients/${b.clientId}?holiday=booking:${b.bookingId}`;

    await signIn(page, w.agent.email);
    await page.goto(holiday);
    const card = page.getByTestId("card-booking-payments");
    await expect(card).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-booking-payments-of")).toContainText("£1,000 paid of £2,400");
    await expect(card).toContainText("Deposit");
    await expect(page.getByTestId("link-manage-in-balances")).toHaveCount(0);

    await signIn(page, w.admin.email);
    await page.goto(holiday);
    await expect(page.getByTestId("card-booking-payments")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("link-manage-in-balances").click();
    await expect(page).toHaveURL(new RegExp(`/agency/balances\\?booking=${b.bookingId}`));
    await expect(page.getByTestId("balance-drawer")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-drawer-client")).toContainText(b.clientName);
  });

  test("a shop manager sees and changes only their own shop; the other shop's booking is 403 and absent from the list and the totals", async ({ page }) => {
    const w = await workWorld(page);
    const mine = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const theirs = await seedBalanceBooking(page, w, w.agent2, { days: 60 });
    await signIn(page, w.manager1.email);
    const r = page.request;
    const s = (await (await r.get(`${BAL}/summary`)).json()) as { data: { owingCount: number } };
    expect(s.data.owingCount).toBe(1);
    const list = (await (await r.get(BAL)).json()) as { data: { rows: { bookingId: string }[] } };
    expect(list.data.rows.map((x) => x.bookingId)).toEqual([mine.bookingId]);
    expect((await recordPayment(r, mine.bookingId, { amountPence: 50_000 })).status()).toBe(201);
    await expectRefused(await recordPayment(r, theirs.bookingId, { amountPence: 50_000 }), 403);
    expect((await r.get(`${BAL}/${theirs.bookingId}`)).status()).toBe(403);
    // Asking for the other shop with ?branchId= does not widen it.
    const widened = await r.get(`${BAL}/summary?branchId=${w.branch2Id}`);
    if (widened.status() === 200) expect(((await widened.json()) as { data: { owingCount: number } }).data.owingCount).toBe(0);
    else expect([400, 403]).toContain(widened.status());
    // The page for the manager shows only their booking.
    await openBalances(page);
    await page.getByTestId("chip-balances-due").click();
    await expect(page.getByTestId(`row-balance-${mine.bookingId}`)).toBeVisible();
    await expect(page.getByTestId(`row-balance-${theirs.bookingId}`)).toHaveCount(0);
    // The owner sees both, and may pick a shop.
    await signIn(page, w.admin.email);
    expect(((await (await r.get(`${BAL}/summary`)).json()) as { data: { owingCount: number } }).data.owingCount).toBe(2);
    expect(((await (await r.get(`${BAL}/summary?branchId=${w.branch2Id}`)).json()) as { data: { owingCount: number } }).data.owingCount).toBe(1);
  });

  test("another agency gets 404 on a booking and on a payment id, and cannot read its payments; nothing changes", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const paymentId = await insertPayment(b.bookingId, 100_000);
    await signIn(page, w.foreign.admin.email);
    const r = page.request;
    expect((await r.get(`${BAL}/${b.bookingId}`)).status()).toBe(404);
    expect((await r.get(`${BAL}/bookings/${b.bookingId}/payments`)).status()).toBe(404);
    expect((await recordPayment(r, b.bookingId, { amountPence: 1000 })).status()).toBe(404);
    expect((await r.patch(`${BAL}/${b.bookingId}/payments/${paymentId}`, { data: { amountPence: 1 } })).status()).toBe(404);
    expect((await r.delete(`${BAL}/${b.bookingId}/payments/${paymentId}`)).status()).toBe(404);
    expect((await r.delete(`${BAL}/${b.bookingId}/legacy-paid`)).status()).toBe(404);
    const list = (await (await r.get(BAL)).json()) as { data: { total: number } };
    expect(list.data.total).toBe(0);
    await signIn(page, w.admin.email);
    expect((await detail(page.request, b.bookingId)).paidPence).toBe(100_000);
    // A payment id from the URL must belong to the booking in the URL.
    const other = await seedBalanceBooking(page, w, w.agent, { days: 70 });
    await signIn(page, w.admin.email);
    expect((await page.request.delete(`${BAL}/${other.bookingId}/payments/${paymentId}`)).status()).toBe(404);
  });

  test("undo paid mark: only the owner, only on a tick-only booking; it logs, and the booking owes its whole total again", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const plain = await seedBalanceBooking(page, w, w.agent, { days: 61 });
    await setLegacyPaid(b.bookingId, true);
    await signIn(page, w.admin.email);
    expect(await detail(page.request, b.bookingId)).toMatchObject({ status: "paid", paidVia: "tick" });

    await signIn(page, w.manager1.email);
    await expectRefused(await page.request.delete(`${BAL}/${b.bookingId}/legacy-paid`), 403, "Only an admin");

    await signIn(page, w.admin.email);
    // No tick on this booking: nothing to undo.
    await expectRefused(await page.request.delete(`${BAL}/${plain.bookingId}/legacy-paid`), 409, "no paid mark");
    // In the drawer.
    await openBalances(page, `booking=${b.bookingId}`);
    await expect(page.getByTestId("drawer-undo-tick")).toBeVisible(); // an admin gets the undo (others only read "marked fully paid")
    await page.getByTestId("button-undo-tick").click();
    await page.getByTestId("button-undo-tick-confirm").click();
    await expect.poll(async () => (await detail(page.request, b.bookingId)).status).toBe("overdue");
    expect(await detail(page.request, b.bookingId)).toMatchObject({ paidPence: 0, stillToPayPence: 240_000, paidVia: null });
    // The mark cannot be undone twice.
    await expectRefused(await page.request.delete(`${BAL}/${b.bookingId}/legacy-paid`), 409);
  });

  test("the old Departures Balances address goes to the new page (keeping ?branchId), Departures lists Tickets only, and the old balances API and tick are gone", async ({ page }) => {
    const w = await workWorld(page);
    await seedBalanceBooking(page, w, w.agent, { days: 60 });
    await signIn(page, w.admin.email);
    await page.goto(`/agency/departures/balances?branchId=${w.agency.branchId}`);
    await expect(page).toHaveURL(new RegExp(`/agency/balances\\?branchId=${w.agency.branchId}`));
    await expect(page.getByTestId("balances-page")).toBeVisible({ timeout: 90_000 });

    await page.goto("/agency/departures");
    await expect(page.getByTestId("card-tickets")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("tab-departures-balances")).toHaveCount(0);
    await expect(page.getByTestId("card-balances")).toHaveCount(0);

    // (An unknown API path may be answered by the page shell, so check it is no longer the JSON list.)
    const old = await page.request.get("/api/v2/departures/balances");
    expect(old.status() === 404 || !(old.headers()["content-type"] ?? "").includes("json")).toBe(true);
    // The "Fully paid" tick is refused: payments are recorded on Balances.
    const b = await seedBalanceBooking(page, w, w.agent, { days: 70 });
    await signIn(page, w.admin.email);
    const tick = await page.request.patch(`/api/v2/departures/${b.bookingId}/checks`, { data: { key: "fullyPaid", value: true } });
    expect(tick.status(), await tick.text()).toBe(400);
    expect(await tick.text()).toMatch(/Balances/);
    expect((await detail(page.request, b.bookingId)).status).not.toBe("paid");
    // The other ticks still work.
    expect((await page.request.patch(`/api/v2/departures/${b.bookingId}/checks`, { data: { key: "passportInfo", value: true } })).status()).toBe(200);
  });

  test("other roles (social media manager, referral agent, homeworker, a user with no shop) get 403 on the page's APIs", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    for (const who of [w.smm, w.referral, w.homeworker, w.noShop]) {
      await signIn(page, who.email);
      expect((await page.request.get(`${BAL}/summary`)).status(), who.email).toBe(403);
      expect((await page.request.get(`${BAL}/${b.bookingId}`)).status(), who.email).toBe(403);
    }
  });
});
