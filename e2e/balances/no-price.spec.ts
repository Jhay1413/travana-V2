/**
 * A booking with no price set (total 0) is never "owing": it is outside every money figure and every count of money still to
 * come in, on Balances, on the Departures list, on the dashboard's "Balances to collect" numbers and on the Daily Brief payments.
 * It is still listed (as "No price set") so someone can fix it. Real server and database.
 *
 * Seeded: P a priced booking (GBP 2,400) and N a booking with no price, both travelling T+60 (14 weeks default, so both are
 * past their balance date); a third booking Q is priced but paid in full by payments.
 */
import { signIn } from "../helpers/deals";
import { fetchBrief } from "../helpers/daily-brief";
import { expect, test } from "../helpers/fixtures";
import { clearPrice, list, payInFull, seedBalanceBooking, summary } from "../helpers/balances";
import { workWorld } from "../helpers/work";
import { dataOf } from "../helpers/deals";

test.describe.configure({ timeout: 180_000 });

test.describe("no price set is never owing", () => {
  test("Balances, Departures, the dashboard's counts and the Daily Brief all leave it out of what is owed", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    const p = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const n = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    const q = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    await clearPrice(n.bookingId);
    await payInFull(q.bookingId);
    await signIn(page, w.admin.email);
    const r = page.request;

    // Balances: one owing booking, one "no price" row, one paid; the money is the priced booking's alone.
    const s = await summary(r);
    expect(s).toMatchObject({ owingCount: 1, totalOwingPence: 240_000, overdueCount: 1, overduePence: 240_000, noTotalCount: 1, paidInFullCount: 1, bulkEligibleCount: 1 });
    const all = await list(r, "filter=all");
    const nRow = all.rows.find((x) => x.bookingId === n.bookingId);
    expect(nRow).toMatchObject({ status: "no_total", totalPence: 0, stillToPayPence: 0, pctPaid: 0 });
    expect(all.rows.find((x) => x.bookingId === p.bookingId)?.status).toBe("overdue");
    // It is not in any bucket filter.
    for (const f of ["overdue", "week", "month", "later"]) expect((await list(r, `filter=${f}`)).rows.map((x) => x.bookingId)).not.toContain(n.bookingId);
    // No reminder can be sent for it, and no payment taken.
    expect((await r.post(`/api/v2/balances/${n.bookingId}/reminders`, { data: { stage: 1 } })).status()).toBe(409);
    expect((await r.post(`/api/v2/balances/${n.bookingId}/payments`, { data: { amountPence: 100, method: "card" } })).status()).toBeGreaterThanOrEqual(400);

    // Departures: "balance due now" and "owing" are true for the priced booking only.
    const dep = await dataOf<{ rows: { bookingId: string; owing: boolean; dueNow: boolean; checks: { fullyPaid: boolean } }[] }>(await r.get("/api/v2/departures"));
    const byId = new Map(dep.rows.map((x) => [x.bookingId, x]));
    expect(byId.get(p.bookingId)).toMatchObject({ owing: true, dueNow: true });
    expect(byId.get(n.bookingId)).toMatchObject({ owing: false, dueNow: false });
    expect(byId.get(q.bookingId)).toMatchObject({ owing: false, dueNow: false });
    expect(byId.get(q.bookingId)?.checks.fullyPaid).toBe(true);

    // The dashboard's "Balances to collect" count (the departures summary) counts the priced booking only.
    const dsum = await dataOf<{ balancesDueByDeparture: { total: number } }>(await r.get("/api/v2/departures/summary?days=90"));
    expect(dsum.balancesDueByDeparture.total).toBe(1);

    // The Daily Brief's payments list.
    const brief = await fetchBrief(page);
    const ids = (brief.payments.rows as { bookingId: string }[]).map((x) => x.bookingId);
    expect(ids).toContain(p.bookingId);
    expect(ids).not.toContain(n.bookingId);
    expect(ids).not.toContain(q.bookingId);
  });

  test("once a price is set the booking becomes owing everywhere at the same time", async ({ page }) => {
    const w = await workWorld(page);
    const n = await seedBalanceBooking(page, w, w.agent, { days: 60 });
    await clearPrice(n.bookingId);
    await signIn(page, w.admin.email);
    expect((await summary(page.request)).owingCount).toBe(0);
    const { queryRows } = await import("../helpers/seed");
    await queryRows(`update booking_table set sales_price = 1500 where id = $1`, [n.bookingId]);
    expect(await summary(page.request)).toMatchObject({ owingCount: 1, totalOwingPence: 150_000, noTotalCount: 0 });
    const dep = await dataOf<{ rows: { bookingId: string; owing: boolean }[] }>(await page.request.get("/api/v2/departures"));
    expect(dep.rows.find((x) => x.bookingId === n.bookingId)?.owing).toBe(true);
  });
});
