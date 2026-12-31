/**
 * The Balances page (/agency/balances): hero totals, the four bucket tiles, the filter chips (opens on "Within a month"; "All owing" = owing + no price set),
 * the agent dropdown, the due date filter, search and paging. Real server and database. Nothing is sent.
 *
 * Seeded (default operator weeks 14, so the balance is due 98 days before travel; every booking is GBP 2,400; T = today):
 *   A  +10 days  by Ann (shop 1)   overdue, travels within 2 weeks
 *   B  +60       by Ann            overdue
 *   C  +101      by Bea (shop 1)   due this week
 *   D  +118      by Sam (shop 2)   due within a month
 *   E  +158      by Ann            due later
 *   F  +60       by Ann            no price set (never in any money figure)
 *   G  +60       by Ann            part paid (GBP 1,000), then another fully paid by payments
 */
import { dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import {
  TRAVEL,
  balanceRowIds,
  clearPrice,
  inDays,
  insertPayment,
  list,
  openBalances,
  payInFull,
  pounds,
  seedBalanceBooking,
  setLegacyPaid,
  summary,
  type SeededBalance,
} from "../helpers/balances";
import { seedDepartureBookings, queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";
import type { Page } from "@playwright/test";

test.describe.configure({ timeout: 240_000 });

interface World {
  w: WorkWorld;
  a: SeededBalance;
  b: SeededBalance;
  c: SeededBalance;
  d: SeededBalance;
  e: SeededBalance;
  f: SeededBalance;
}

async function seed(page: Page): Promise<World> {
  const w = await workWorld(page);
  const a = await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.overdueSoon });
  const b = await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.overdue });
  const c = await seedBalanceBooking(page, w, w.agentB, { days: TRAVEL.week });
  const d = await seedBalanceBooking(page, w, w.agent2, { days: TRAVEL.month });
  const e = await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.later });
  const f = await seedBalanceBooking(page, w, w.agent, { days: TRAVEL.overdue });
  await clearPrice(f.bookingId);
  return { w, a, b, c, d, e, f };
}

test.describe("Balances page", () => {
  test("the hero, the four tiles and the chips add up from the real bookings; a booking with no price is left out of every figure", { tag: "@smoke" }, async ({ page }) => {
    const { w, a, b, c, d, e, f } = await seed(page);
    await signIn(page, w.admin.email);

    // The API first (the screen reads the same numbers).
    const s = await summary(page.request);
    expect(s.owingCount).toBe(5);
    expect(s.totalOwingPence).toBe(5 * 240_000);
    expect(s.overdueCount).toBe(2);
    expect(s.overduePence).toBe(2 * 240_000);
    expect(s.buckets.overdue).toMatchObject({ count: 2, pence: 480_000, travelWithin14: 1 });
    expect(s.buckets.week).toMatchObject({ count: 1, pence: 240_000 });
    expect(s.buckets.month).toMatchObject({ count: 1, pence: 240_000 });
    expect(s.buckets.later).toMatchObject({ count: 1, pence: 240_000 });
    expect(s.noTotalCount).toBe(1);
    expect(s.paidInFullCount).toBe(0);
    expect(s.agents.map((x) => x.name).sort()).toEqual(["Ann Agent", "Bea Agentb", "Sam Secondshop"].sort());

    await openBalances(page);
    // The page opens on "Within a month": only D.
    await expect(page.getByTestId("chip-balances-month")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => balanceRowIds(page)).toEqual([d.bookingId]);
    // The dropdowns sit on the chips' line, at the right.
    const chips = await page.getByTestId("balances-chips").boundingBox();
    const filters = await page.getByTestId("balances-filters").boundingBox();
    if (!chips || !filters) throw new Error("The chips or the dropdowns are not on screen");
    expect(Math.abs(chips.y + chips.height / 2 - (filters.y + filters.height / 2))).toBeLessThan(4);
    expect(filters.x).toBeGreaterThanOrEqual(chips.x + chips.width);
    await page.getByTestId("chip-balances-due").click();
    await expect(page.getByTestId("text-balances-total")).toHaveText(pounds(1_200_000));
    await expect(page.getByTestId("text-balances-total-sub")).toHaveText(`across 5 bookings · ${pounds(480_000)} of it overdue`);
    await expect(page.getByTestId("text-balances-collected")).toContainText(`${pounds(0)} collected so far in ${s.monthLabel}`);

    // Tiles.
    await expect(page.getByTestId("tile-balances-overdue-value")).toHaveText(pounds(480_000));
    await expect(page.getByTestId("tile-balances-overdue-sub")).toHaveText("2 bookings · 1 travel within 2 weeks");
    await expect(page.getByTestId("tile-balances-week-value")).toHaveText(pounds(240_000));
    await expect(page.getByTestId("tile-balances-week-sub")).toHaveText("1 booking");
    await expect(page.getByTestId("tile-balances-month-value")).toHaveText(pounds(240_000));
    await expect(page.getByTestId("tile-balances-later-value")).toHaveText(pounds(240_000));

    // Chips: "All owing" holds the five owing plus the no-price booking.
    await expect(page.getByTestId("chip-balances-due")).toHaveText("Balances due 4");
    await expect(page.getByTestId("chip-balances-due")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("chip-balances-all")).toHaveText("All owing 6");
    await expect(page.getByTestId("chip-balances-overdue")).toHaveText("Overdue 2");
    await expect(page.getByTestId("chip-balances-week")).toHaveText("This week 1");
    await expect(page.getByTestId("chip-balances-month")).toHaveText("Within a month 1");
    await expect(page.getByTestId("chip-balances-later")).toHaveCount(0);
    await expect(page.getByTestId("chip-balances-paid")).toHaveText("Paid in full 0");

    // Balances due: overdue and due within a month, without the later or the no-price booking.
    await expect.poll(() => balanceRowIds(page)).toEqual([a.bookingId, b.bookingId, c.bookingId, d.bookingId]);

    // All owing, soonest due date first: A (most overdue), B, C, D, E; the no-price booking is in the list too.
    await page.getByTestId("chip-balances-all").click();
    await expect.poll(async () => (await balanceRowIds(page)).length).toBe(6);
    expect((await balanceRowIds(page)).filter((id) => id !== f.bookingId)).toEqual([a.bookingId, b.bookingId, c.bookingId, d.bookingId, e.bookingId]);
    expect(await balanceRowIds(page)).toContain(f.bookingId);
  });

  test("a booking with no price shows 'No price set' and has no balance, chase button or payment form", async ({ page }) => {
    const { w, f } = await seed(page);
    await signIn(page, w.admin.email);
    await openBalances(page);
    await page.getByTestId("chip-balances-all").click();
    const row = page.getByTestId(`row-balance-${f.bookingId}`);
    await expect(row).toHaveAttribute("data-status", "no_total");
    await expect(row).toContainText("No price set");
    await expect(page.getByTestId(`button-balance-chase-${f.bookingId}`)).toHaveCount(0);
    await page.getByTestId(`button-balance-open-${f.bookingId}`).click();
    await expect(page.getByTestId("balance-drawer")).toBeVisible();
    await expect(page.getByTestId("text-no-total")).toBeVisible();
    await expect(page.getByTestId("input-payment-amount")).toHaveCount(0);
  });

  test("tiles and chips filter the list; pressing the active tile clears it; the agent dropdown and the search narrow it", async ({ page }) => {
    const { w, a, b, c, d, e } = await seed(page);
    await signIn(page, w.admin.email);
    await openBalances(page);
    await expect(page.getByTestId("balances-tiles")).toBeVisible({ timeout: 60_000 });

    await page.getByTestId("tile-balances-overdue").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([a.bookingId, b.bookingId]);
    await expect(page.getByTestId("text-balances-list-title")).toContainText("Overdue");
    await page.getByTestId("tile-balances-overdue").click();
    await expect(page.getByTestId("chip-balances-due")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("text-balances-list-title")).toContainText("Balances due");
    await expect(page.getByTestId("text-balances-list-count")).toHaveText("4");

    await page.getByTestId("chip-balances-week").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([c.bookingId]);
    await page.getByTestId("chip-balances-month").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([d.bookingId]);
    // Due later is a figure, not a button.
    await expect(page.getByTestId("tile-balances-later")).not.toHaveAttribute("aria-pressed", /.*/);
    await page.getByTestId("chip-balances-all").click();

    // Agent dropdown: Sam (shop 2) has only D.
    await page.getByTestId("select-balances-agent").click();
    await page.getByRole("option", { name: "Sam Secondshop" }).click();
    await expect.poll(() => balanceRowIds(page)).toEqual([d.bookingId]);
    await page.getByTestId("select-balances-agent").click();
    await page.getByRole("option", { name: "Every agent" }).click();
    await expect.poll(async () => (await balanceRowIds(page)).length).toBe(6);

    // Search by client name.
    await page.getByTestId("input-balances-search").fill(c.clientName.split(" ")[1]);
    await expect.poll(() => balanceRowIds(page)).toEqual([c.bookingId]);
    await page.getByTestId("input-balances-search").fill("zzzz-nothing");
    await expect(page.getByTestId("balances-empty")).toBeVisible();
  });

  test("the due date filter: a month or custom dates leave a date-window chip for All owing; From after To sends nothing; a date chip clears them", async ({ page }) => {
    const { w, c, e } = await seed(page);
    await signIn(page, w.admin.email);
    await openBalances(page);
    const due = inDays(TRAVEL.later - 98); // E's due date

    await page.getByTestId("select-balances-due").click();
    await page.getByRole("option", { name: "Custom dates" }).click();
    await page.getByTestId("input-balances-due-from").fill(due);
    await expect(page.getByTestId("chip-balances-all")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("input-balances-due-to").fill(due);
    await expect.poll(() => balanceRowIds(page)).toEqual([e.bookingId]);
    await expect(page.getByTestId("text-balances-list-count")).toHaveText("1");
    await expect(page.getByTestId("text-balances-list-dates")).toContainText("due ");

    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("dueFrom=")) sent.push(r.url());
    });
    await page.getByTestId("input-balances-due-to").fill(inDays(1));
    await expect(page.getByTestId("text-balances-due-error")).toHaveText("The From date must be on or before the To date.");
    expect(sent).toHaveLength(0);
    expect((await page.request.get(`/api/v2/balances?dueFrom=${due}&dueTo=${inDays(1)}`)).status()).toBe(400);

    await page.getByTestId("button-balances-due-clear").click();
    await expect(page.getByTestId("text-balances-list-dates")).toHaveCount(0);

    // A date chip drops the picked dates.
    await page.getByTestId("select-balances-due").click();
    await page.getByRole("option", { name: "Custom dates" }).click();
    await page.getByTestId("input-balances-due-from").fill(inDays(400));
    await expect(page.getByTestId("balances-empty")).toHaveText("No balances match those filters.");
    await page.getByTestId("chip-balances-week").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([c.bookingId]);
    await expect(page.getByTestId("text-balances-list-dates")).toHaveCount(0);
  });

  test("paid in full: part-paid stays owing with its percentage; payments that reach the total, and an old Fully paid tick, move a booking to Paid in full", async ({ page }) => {
    const { w, b, c, e } = await seed(page);
    await insertPayment(b.bookingId, 100_000);
    await payInFull(c.bookingId);
    await setLegacyPaid(e.bookingId, true);
    await signIn(page, w.admin.email);

    const s = await summary(page.request);
    expect(s.paidInFullCount).toBe(2);
    expect(s.owingCount).toBe(3);
    expect(s.totalOwingPence).toBe(240_000 * 3 - 100_000);
    const all = await list(page.request, "filter=all");
    const bRow = all.rows.find((r) => r.bookingId === b.bookingId);
    expect(bRow).toMatchObject({ paidPence: 100_000, stillToPayPence: 140_000, pctPaid: 41, status: "overdue", paidVia: null });
    const paid = await list(page.request, "filter=paid");
    const byId = new Map(paid.rows.map((r) => [r.bookingId, r]));
    expect(byId.get(c.bookingId)).toMatchObject({ paidVia: "payments", status: "paid", stillToPayPence: 0 });
    expect(byId.get(e.bookingId)).toMatchObject({ paidVia: "tick", status: "paid", stillToPayPence: 0 });

    await openBalances(page);
    await page.getByTestId("chip-balances-paid").click();
    await expect.poll(() => balanceRowIds(page)).toEqual([c.bookingId, e.bookingId]); // paid rows: soonest travel first
    await expect(page.getByTestId(`text-balance-paid-${c.bookingId}`)).toContainText("Paid");
    // Part paid shows what is left, not the total.
    await page.getByTestId("chip-balances-all").click();
    await expect(page.getByTestId(`text-balance-still-${b.bookingId}`)).toHaveText(pounds(140_000));
  });

  test("more than 25 bookings page by 25: the pager text and buttons, and the list API's paging rules", async ({ page }) => {
    const w = await workWorld(page);
    const rows = await seedDepartureBookings({ userId: w.agent.id, orgId: w.agency.orgId, branchId: w.agency.branchId, holidayTypeId: w.agency.ref.packageType, count: 30, prefix: "BAL", daysAhead: 10 });
    await queryRows(`update booking_table set sales_price = 1000 where id = any($1::uuid[])`, [rows.map((r) => r.bookingId)]);
    await signIn(page, w.admin.email);

    const first = await list(page.request, "filter=all");
    expect(first).toMatchObject({ total: 30, page: 1, pageSize: 25 });
    expect(first.rows).toHaveLength(25);
    const second = await list(page.request, "filter=all&page=2");
    expect(second.rows).toHaveLength(5);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.bookingId)).size).toBe(30);
    for (const bad of ["page=0", "pageSize=101", "filter=bogus", `q=${"x".repeat(81)}`]) {
      expect((await page.request.get(`/api/v2/balances?${bad}`)).status(), bad).toBe(400);
    }

    await openBalances(page);
    await page.getByTestId("chip-balances-due").click();
    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 1 to 25 of 30");
    await expect(page.getByTestId("button-balances-prev")).toBeDisabled();
    await page.getByTestId("button-balances-next").click();
    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 26 to 30 of 30");
    await expect.poll(async () => (await balanceRowIds(page)).length).toBe(5);
  });

  test("a booking that has already travelled is not on the page or in any total", async ({ page }) => {
    const w = await workWorld(page);
    const gone = await seedBalanceBooking(page, w, w.agent, { days: -3 });
    const today = await seedBalanceBooking(page, w, w.agent, { days: 0 });
    await signIn(page, w.admin.email);
    const s = await summary(page.request);
    expect(s.owingCount).toBe(1);
    const all = await list(page.request, "filter=all");
    expect(all.rows.map((r) => r.bookingId)).toEqual([today.bookingId]);
    expect(all.rows.map((r) => r.bookingId)).not.toContain(gone.bookingId);
  });

  test("the money figures keep working when nothing is owing: the empty message and a disabled bulk button", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    await openBalances(page);
    await expect(page.getByTestId("text-balances-total")).toHaveText("£0");
    await expect(page.getByTestId("balances-empty")).toBeVisible();
    await expect(page.getByTestId("button-balances-bulk")).toBeDisabled();
    expect(await dataOf(await page.request.get("/api/v2/balances/summary"))).toMatchObject({ owingCount: 0, bulkEligibleCount: 0 });
  });
});
