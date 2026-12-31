/**
 * Departures and balances: both lists are paged, searched and filtered on the server (25 a page).
 *
 * Seeded per test (own agency, shop 1): N live bookings PGR-001..PGR-N, travelling 11..(10+N) days ahead, one client each
 * ("Pax 001 Pager"...), supplier refs SUP-001... With the default operator weeks (14) every one of them is balance due now.
 * Checked here: the pager text and buttons on both tabs, page order across pages, the counts around the list never moving with the
 * search or the page, the search going to the server (and back to page 1), and a tick that makes a row leave the page
 * (counts follow; a page that no longer exists steps back).
 */
import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedDepartureBookings } from "../helpers/seed";
import { balanceRowIds } from "../helpers/balances";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

interface PageBody {
  rows: Array<{ bookingId: string; haysRef: string }>;
  total: number;
  page: number;
  pageSize: number;
}

async function seed(page: Page, count: number): Promise<{ w: WorkWorld; rows: Array<{ bookingId: string; haysRef: string }> }> {
  const w = await workWorld(page);
  const rows = await seedDepartureBookings({
    userId: w.agent.id,
    orgId: w.agency.orgId,
    branchId: w.agency.branchId,
    holidayTypeId: w.agency.ref.packageType,
    count,
    prefix: "PGR",
  });
  return { w, rows };
}

const ticketRowIds = (page: Page): Promise<string[]> =>
  page.locator('[data-testid^="row-ticket-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("row-ticket-", "")));

async function primeFourChecks(page: Page, bookingId: string): Promise<void> {
  for (const key of ["checkIn", "ticketsInHouse", "passportInfo", "ticketsPickUp"]) {
    expect((await page.request.patch(`/api/v2/departures/${bookingId}/checks`, { data: { key, value: true } })).status()).toBe(200);
  }
}

test.describe("Departures lists: paging and server search", () => {
  test("Tickets: 25 a page, pager text and buttons, order carries across pages, counts stay whole-list", { tag: "@smoke" }, async ({ page }) => {
    const { w, rows } = await seed(page, 30);
    await signIn(page, w.admin.email);
    await page.goto("/agency/departures");
    await expect(page.getByTestId("card-tickets")).toBeVisible();

    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");
    await expect(page.getByTestId("button-tickets-prev")).toBeDisabled();
    await expect(page.getByTestId("button-tickets-next")).toBeEnabled();
    await expect.poll(() => ticketRowIds(page)).toEqual(rows.slice(0, 25).map((r) => r.bookingId));
    // The counts describe all 30, not the 25 on screen.
    await expect(page.getByTestId("text-tickets-status")).toContainText("30 departures · 0 completed");
    await expect(page.getByTestId("segment-tickets-todo")).toContainText("To do 30");
    // (The tab strip is gone: Departures is the Tickets list only, so there is no tab to carry a count.)
    await expect(page.getByTestId("tab-departures-tickets")).toHaveCount(0);

    await page.getByTestId("button-tickets-next").click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 26 to 30 of 30");
    await expect.poll(() => ticketRowIds(page)).toEqual(rows.slice(25).map((r) => r.bookingId));
    await expect(page.getByTestId("button-tickets-next")).toBeDisabled();
    await expect(page.getByTestId("text-tickets-status")).toContainText("30 departures");

    await page.getByTestId("button-tickets-prev").click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");
  });

  test("Tickets: the search goes to the server, finds rows on other pages, returns to page 1 and leaves the counts alone", async ({ page }) => {
    const { w, rows } = await seed(page, 30);
    await signIn(page, w.admin.email);
    await page.goto("/agency/departures");
    await page.getByTestId("button-tickets-next").click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 26 to 30 of 30");

    // PGR-003 sits on page 1, we are on page 2: the search must reach it and put us back on page 1.
    const searched = page.waitForResponse((r) => r.url().includes("/api/v2/departures/tickets") && r.url().includes("q=PGR-003"));
    await page.getByTestId("input-tickets-search").fill("PGR-003");
    const body = (await (await searched).json() as { data: PageBody }).data;
    expect(body.rows.map((r) => r.haysRef)).toEqual(["PGR-003"]);
    expect(body).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    await expect.poll(() => ticketRowIds(page)).toEqual([rows[2].bookingId]);
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 1 of 1");
    await expect(page.getByTestId("button-tickets-next")).toBeDisabled();
    // Whole-list numbers do not move with the search.
    await expect(page.getByTestId("text-tickets-status")).toContainText("30 departures");
    await expect(page.getByTestId("segment-tickets-todo")).toContainText("To do 30");

    // Name, destination-less wildcard and no-match.
    await page.getByTestId("input-tickets-search").fill("pax 012");
    await expect.poll(() => ticketRowIds(page)).toEqual([rows[11].bookingId]);
    await page.getByTestId("input-tickets-search").fill("%");
    await expect(page.getByTestId("departures-empty")).toContainText("No trips match");
    await expect(page.getByTestId("text-tickets-status")).toContainText("30 departures");

    await page.getByTestId("input-tickets-search").fill("");
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");
  });

  test("Tickets: completing a trip makes it leave To do, the counts follow and the next trip moves up onto the page", async ({ page }) => {
    const { w, rows } = await seed(page, 30);
    await signIn(page, w.admin.email);
    await primeFourChecks(page, rows[0].bookingId);
    await page.goto("/agency/departures");
    await expect(page.getByTestId(`tick-passportInfo-${rows[0].bookingId}`)).toBeChecked();

    await page.getByTestId(`tick-completed-${rows[0].bookingId}`).click();
    await expect(page.getByTestId(`row-ticket-${rows[0].bookingId}`)).toHaveCount(0);
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 29");
    // PGR-026 was on page 2 and now fills the 25th place.
    await expect.poll(() => ticketRowIds(page)).toEqual(rows.slice(1, 26).map((r) => r.bookingId));
    await expect(page.getByTestId("segment-tickets-todo")).toContainText("To do 29");
    await expect(page.getByTestId("segment-tickets-done")).toContainText("Completed 1");
    await expect(page.getByTestId("text-tickets-status")).toContainText("30 departures · 1 completed");

    // Completed shows it.
    await page.getByTestId("segment-tickets-done").click();
    await expect.poll(() => ticketRowIds(page)).toEqual([rows[0].bookingId]);
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 1 of 1");
  });

  test("Tickets: when the last row of the last page leaves, the page steps back to the last page that still exists", async ({ page }) => {
    const { w, rows } = await seed(page, 26);
    await signIn(page, w.admin.email);
    await primeFourChecks(page, rows[25].bookingId);
    await page.goto("/agency/departures");
    await page.getByTestId("button-tickets-next").click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 26 to 26 of 26");

    await page.getByTestId(`tick-completed-${rows[25].bookingId}`).click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 25");
    await expect.poll(() => ticketRowIds(page)).toEqual(rows.slice(0, 25).map((r) => r.bookingId));
    await expect(page.getByTestId("button-tickets-next")).toBeDisabled();
  });

  test("Tickets: a failed page request keeps the search box and Show control, and Try again recovers", async ({ page }) => {
    const { w, rows } = await seed(page, 30);
    await signIn(page, w.admin.email);
    await page.goto("/agency/departures");
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");

    await page.route("**/api/v2/departures/tickets**", (route) =>
      route.request().url().includes("q=PGR-003") ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) }) : route.continue(),
    );
    await page.getByTestId("input-tickets-search").fill("PGR-003");
    await expect(page.getByTestId("departures-error")).toBeVisible();
    await expect(page.getByTestId("input-tickets-search")).toBeVisible();
    await expect(page.getByTestId("input-tickets-search")).toHaveValue("PGR-003");
    await expect(page.getByTestId("segment-tickets-todo")).toBeVisible();
    await expect(page.getByTestId("select-tickets-operator")).toBeVisible();

    await page.unroute("**/api/v2/departures/tickets**");
    await page.getByTestId("button-tickets-retry").click();
    await expect(page.getByTestId("departures-error")).toHaveCount(0);
    await expect.poll(() => ticketRowIds(page)).toEqual([rows[2].bookingId]);
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 1 of 1");
  });

  test("Tickets: Previous and Next are off while a filter change is loading, and work again once it has arrived", async ({ page }) => {
    const { w } = await seed(page, 30);
    await signIn(page, w.admin.email);
    await page.goto("/agency/departures");
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");
    await expect(page.getByTestId("button-tickets-next")).toBeEnabled();

    await page.route("**/api/v2/departures/tickets**", async (route) => {
      if (route.request().url().includes("show=all")) await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue();
    });
    await page.getByTestId("segment-tickets-all").click();
    await expect(page.getByTestId("button-tickets-next")).toBeDisabled();
    await expect(page.getByTestId("button-tickets-prev")).toBeDisabled();
    // The last settled page's text stays with the rows meanwhile.
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 1 to 25 of 30");
    await expect(page.getByTestId("button-tickets-next")).toBeEnabled();
    await page.getByTestId("button-tickets-next").click();
    await expect(page.getByTestId("text-tickets-page")).toHaveText("Showing 26 to 30 of 30");
  });

  test("Balances (now /agency/balances): 25 a page, soonest due first, search by booking reference on the server, a payment in full leaves All owing", async ({ page }) => {
    const { w, rows } = await seed(page, 30);
    // The seeded bookings have no price; give them one so they are owing.
    await queryRows(`update booking_table set sales_price = 1000 where id = any($1::uuid[])`, [rows.map((r) => r.bookingId)]);
    await signIn(page, w.admin.email);
    await page.goto("/agency/balances");
    await expect(page.getByTestId("balances-page")).toBeVisible({ timeout: 90_000 });
    // The page opens on "Within a month"; these are all overdue.
    await page.getByTestId("chip-balances-all").click();

    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 1 to 25 of 30");
    await expect(page.getByTestId("button-balances-prev")).toBeDisabled();
    await expect.poll(() => balanceRowIds(page)).toEqual(rows.slice(0, 25).map((r) => r.bookingId));

    await page.getByTestId("button-balances-next").click();
    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 26 to 30 of 30");
    await expect.poll(() => balanceRowIds(page)).toEqual(rows.slice(25).map((r) => r.bookingId));

    // The booking reference is searched on the server (PGR-012); the totals stay put.
    await page.getByTestId("input-balances-search").fill("PGR-012");
    await expect.poll(() => balanceRowIds(page)).toEqual([rows[11].bookingId]);
    await expect(page.getByTestId("chip-balances-all")).toHaveText("All owing 30");
    await page.getByTestId("input-balances-search").fill("");
    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 1 to 25 of 30");

    // Pay the first one in full: it leaves All owing, the counts follow and PGR-026 moves up.
    await queryRows(
      `insert into booking_payments (org_id, booking_id, amount, method, paid_at) values ($1, $2, 1000, 'card', current_date)`,
      [w.agency.orgId, rows[0].bookingId],
    );
    await page.reload();
    await page.getByTestId("chip-balances-all").click();
    await expect(page.getByTestId("chip-balances-all")).toHaveText("All owing 29");
    await expect(page.getByTestId("chip-balances-paid")).toHaveText("Paid in full 1");
    await expect(page.getByTestId("text-balances-page")).toHaveText("Showing 1 to 25 of 29");
    await expect.poll(() => balanceRowIds(page)).toEqual(rows.slice(1, 26).map((r) => r.bookingId));
  });

  test("the pager API: bad paging is refused, a manager is held to their shop, and the counts endpoint ignores paging", async ({ page }) => {
    const { w } = await seed(page, 3);
    await signIn(page, w.admin.email);
    for (const bad of ["page=0", "pageSize=101", "show=bogus", "q=" + "x".repeat(81), "limit=5"]) {
      expect((await page.request.get(`/api/v2/departures/tickets?${bad}`)).status(), bad).toBe(400);
    }
    // The old Balances list endpoint is gone (the page is /agency/balances, API /api/v2/balances).
    const old = await page.request.get("/api/v2/departures/balances");
    expect(old.status() === 404 || !(old.headers()["content-type"] ?? "").includes("json")).toBe(true);
    expect((await page.request.get("/api/v2/departures/facets?show=all")).status()).toBe(400);
    const facets = await dataOf<{ ticketCounts: { total: number }; operators: string[] }>(await page.request.get("/api/v2/departures/facets"));
    expect(facets.ticketCounts.total).toBe(3);

    await signIn(page, w.manager2.email);
    const mine = await dataOf<PageBody>(await page.request.get("/api/v2/departures/tickets?show=all"));
    expect(mine.total).toBe(0);
    expect((await page.request.get(`/api/v2/departures/tickets?branchId=${w.agency.branchId}`)).status()).toBe(403);
    await signIn(page, w.agent.email);
    expect((await page.request.get("/api/v2/departures/tickets")).status()).toBe(403);
  });
});
