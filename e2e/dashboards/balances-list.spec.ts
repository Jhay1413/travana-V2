/**
 * The Balances list (/agency/balances, which replaced the "Fully paid" tick list at /agency/departures/balances): every owing booking,
 * soonest balance due date first, and ?branchId= scoping. A branch manager cannot widen their scope with another branch's id.
 * (The money, payments and reminders are in e2e/balances/.)
 *
 * Seeded (default operator weeks = 14, so the final balance is due 98 days before travel; T = today):
 *   shop 1 (Ann): A +60 days (due T-38), B +20 (due T-78), C +150 (due T+52), D +120 (due T+22)
 *   shop 2 (Sam): E +40 (due T-58)
 * Agency view order by due date: B, E, A, D, C. Shop 1 only: B, A, D, C. The page opens on "Within a month" (only D), so the specs pick
 * "Balances due", which leaves C (due later) out until "All owing" is picked.
 */
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { balanceRowIds, list, openBalances, seedBalanceBooking, summary } from "../helpers/balances";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

interface World {
  w: WorkWorld;
  ids: { a: string; b: string; c: string; d: string; e: string };
}

async function seed(page: Page): Promise<World> {
  const w = await workWorld(page);
  const a = await seedBalanceBooking(page, w, w.agent, { days: 60, title: "A due" });
  const b = await seedBalanceBooking(page, w, w.agent, { days: 20, title: "B due" });
  const c = await seedBalanceBooking(page, w, w.agent, { days: 150, title: "C not yet" });
  const d = await seedBalanceBooking(page, w, w.agent, { days: 120, title: "D not yet" });
  const e = await seedBalanceBooking(page, w, w.agent2, { days: 40, title: "E other shop" });
  return { w, ids: { a: a.bookingId, b: b.bookingId, c: c.bookingId, d: d.bookingId, e: e.bookingId } };
}

test.describe("Balances list", () => {
  test("agency view: rows in due-date order with their due dates and status pills", { tag: "@smoke" }, async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.admin.email);
    await openBalances(page);
    await page.getByTestId("chip-balances-due").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([ids.b, ids.e, ids.a, ids.d]);
    await page.getByTestId("chip-balances-all").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([ids.b, ids.e, ids.a, ids.d, ids.c]);
    for (const id of [ids.a, ids.b, ids.e]) await expect(page.getByTestId(`row-balance-${id}`)).toHaveAttribute("data-status", "overdue");
    await expect(page.getByTestId(`row-balance-${ids.d}`)).toHaveAttribute("data-status", "month");
    await expect(page.getByTestId(`row-balance-${ids.c}`)).toHaveAttribute("data-status", "later");
    const s = await summary(page.request);
    expect(s).toMatchObject({ owingCount: 5, overdueCount: 3, paidInFullCount: 0 });
  });

  test("?branchId= limits the list to that shop", async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.admin.email);
    await openBalances(page, `branchId=${w.agency.branchId}`);
    await page.getByTestId("chip-balances-due").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([ids.b, ids.a, ids.d]);
    await openBalances(page, `branchId=${w.branch2Id}`);
    await page.getByTestId("chip-balances-due").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([ids.e]);
    // A malformed id means the whole agency.
    await openBalances(page, "branchId=nope");
    await page.getByTestId("chip-balances-due").click();
    await expect.poll(async () => (await balanceRowIds(page)).length).toBe(4);
  });

  test("a branch manager sees only their own shop and cannot widen it with another branch id", async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.manager1.email);
    await openBalances(page);
    await page.getByTestId("chip-balances-due").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([ids.b, ids.a, ids.d]);
    const res = await page.request.get(`/api/v2/balances?branchId=${w.branch2Id}`);
    if (res.status() === 200) {
      const body = (await res.json()) as { data: { rows: { bookingId: string }[] } };
      expect(body.data.rows.map((r) => r.bookingId)).not.toContain(ids.e);
    } else {
      expect([400, 403, 404]).toContain(res.status());
    }
    expect((await list(page.request)).rows.map((r) => r.bookingId)).not.toContain(ids.e);
  });
});
