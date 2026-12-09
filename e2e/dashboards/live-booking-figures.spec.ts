/**
 * One "live booking" rule for every figure: a booking counts when the BOOKING is not LOST, not inactive, and the deal is not a
 * test deal. The deal's own is_active flag does not matter to booking figures.
 *
 * One seeded agency, expectations added up by hand:
 *   live                              100   counts
 *   live booking on a switched-off deal 7   counts (the deal flag no longer matters)
 *   LOST booking                    1,000   out
 *   inactive booking                2,000   out
 *   booking on a test deal          4,000   out
 * so this month: profit 107 from 2 bookings, on the admin dashboard, the agent dashboard, the agent profile, the branch overview
 * and the reports. Everything is made today, so it is in every period the screens use.
 *
 * Not covered here: the open-quote exclusion for a converted deal (integration tests dashboard.repository.open-quotes pin the SQL).
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { queryRows } from "../helpers/seed";
import { sharedWorld } from "../helpers/shared-world";
import { seedBooking, workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

interface World {
  w: WorkWorld;
  live: { transactionId: string; bookingId: string };
  switchedOff: { transactionId: string; bookingId: string };
}

async function seed(page: Page): Promise<World> {
  const w = await workWorld(page);
  await signIn(page, w.agent.email);
  const now = new Date();
  const client = await apiCreateClient(page.request);
  const bw = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
  const one = (title: string, pkg: number) => seedBooking(page.request, bw, { title, packageCommission: pkg, createdAt: now, clientId: client.id });
  const live = await one("Live", 100);
  const switchedOff = await one("Switched-off deal", 7);
  const lost = await one("Lost booking", 1000);
  const inactive = await one("Inactive booking", 2000);
  const test = await one("Test deal", 4000);
  await queryRows(`update transaction set is_active = false where id = $1`, [switchedOff.transactionId]);
  await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [lost.bookingId]);
  await queryRows(`update booking_table set is_active = false where id = $1`, [inactive.bookingId]);
  await queryRows(`update transaction set is_test = true where id = $1`, [test.transactionId]);
  return { w, live, switchedOff };
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

test.describe("lost, inactive and test bookings are out of every figure; a live booking on a switched-off deal is in", () => {
  // Every test here only reads the one seeded agency (helpers/shared-world.ts); each signs in as the person it needs.
  const shared = sharedWorld(seed, async () => undefined);
  test("admin dashboard: this month's profit and booking count", { tag: "@smoke" }, async ({ page }) => {
    const { w } = await shared.use(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("section-profit-target")).toBeVisible();
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText("£107");
    await expect(page.getByTestId("tile-profit-month")).toContainText("2 bookings so far");
    await expect(page.getByTestId("tile-profit-today-value")).toHaveText("£107");
  });

  test("agent dashboard: today and this month", async ({ page }) => {
    const { w } = await shared.use(page);
    await signIn(page, w.agent.email);
    const stats = page.waitForResponse((r) => r.url().includes("/api/v2/dashboard/agent-stats"));
    await Promise.all([stats, page.goto("/agent-overview")]);
    await expect(page.getByTestId("card-agent-dashboard")).toBeVisible();
    await expect(page.getByTestId("stat-value-todays-profit")).toHaveText("£107");
    await expect(page.getByTestId("stat-value-this-month")).toHaveText("£107");
    await expect(page.getByTestId("stat-box-this-month")).toContainText("2 Bookings this Month");
  });

  test("agent profile: profit and bookings", async ({ page }) => {
    const { w } = await shared.use(page);
    await signIn(page, w.admin.email);
    await page.goto(`/agents/${w.agent.id}`);
    await expect(page.getByTestId("agent-profile-hero")).toBeVisible();
    await expect(page.getByTestId("hero-profit")).toContainText("£107");
    await expect(page.getByTestId("hero-bookings")).toContainText("2");
    await expect(page.getByTestId("hero-bookings")).not.toContainText("5");
  });

  test("branch overview: the branch manager's month commission and booking count (page and API)", async ({ page }) => {
    const { w } = await shared.use(page);
    await signIn(page, w.manager1.email);
    await page.goto("/branch-overview");
    await expect(page.getByTestId("branch-overview-page")).toBeVisible();
    const stats = await dataOf<{ kpis: { monthCommission: number; monthBookingsCount: number } }>(await page.request.get("/api/v2/branch-overview/stats"));
    expect(stats.kpis.monthCommission).toBe(107);
    expect(stats.kpis.monthBookingsCount).toBe(2);
    const team = await dataOf<unknown>(await page.request.get("/api/v2/branch-overview/agents-performance"));
    expect(JSON.stringify(team)).toContain("107");
  });

  test("reports: sales totals and the agents report (page loads, API figures)", async ({ page }) => {
    const { w } = await shared.use(page);
    await signIn(page, w.admin.email);
    const from = ymd(new Date(Date.now() - 30 * 86_400_000));
    const to = ymd(new Date(Date.now() + 2 * 86_400_000));
    const sales = await dataOf<{ totals: { commission: number; bookings: number } }>(await page.request.get(`/api/v2/reports/sales?from=${from}&to=${to}`));
    expect(sales.totals.commission).toBe(107);
    expect(sales.totals.bookings).toBe(2);
    const agents = await dataOf<{ totals: { commission: number; bookings: number } }>(await page.request.get(`/api/v2/reports/agents?from=${from}&to=${to}`));
    expect(agents.totals.commission).toBe(107);
    expect(agents.totals.bookings).toBe(2);
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto("/reports");
    // The page is a lazy chunk plus one query: under four parallel workers it can take longer than the default 10s to draw the tiles.
    await expect(page.getByTestId("sales-report")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText("107").first()).toBeVisible();
    expect(problems).toEqual([]);
  });
});

/**
 * A deal whose is_test is NULL (a legacy row) is a real deal: its booking counts. One live booking of 100 plus one of 3 on a NULL
 * is_test deal = 103 from 2 bookings.
 */
async function seedNull(page: Page) {
  const w = await workWorld(page);
  await signIn(page, w.agent.email);
  const client = await apiCreateClient(page.request);
  const bw = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
  const now = new Date();
  await seedBooking(page.request, bw, { title: "Live", packageCommission: 100, createdAt: now, clientId: client.id });
  const legacy = await seedBooking(page.request, bw, { title: "Deal with is_test NULL", packageCommission: 3, createdAt: now, clientId: client.id });
  await queryRows(`update transaction set is_test = null where id = $1`, [legacy.transactionId]);
  return w;
}

test.describe("a deal whose is_test is NULL counts as a real deal", () => {
  const shared = sharedWorld(seedNull, async () => undefined);
  test("agent dashboard and agent profile", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.agent.email);
    await page.goto("/agent-overview");
    await expect(page.getByTestId("stat-value-this-month")).toHaveText("£103");
    await signIn(page, w.admin.email);
    await page.goto(`/agents/${w.agent.id}`);
    await expect(page.getByTestId("hero-profit")).toContainText("£103");
  });

  test("admin dashboard", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText("£103");
    await expect(page.getByTestId("tile-profit-month")).toContainText("2 bookings so far");
  });

  test("branch overview and reports", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.manager1.email);
    const stats = await dataOf<{ kpis: { monthCommission: number; monthBookingsCount: number } }>(await page.request.get("/api/v2/branch-overview/stats"));
    expect(stats.kpis.monthCommission).toBe(103);
    await signIn(page, w.admin.email);
    const from = ymd(new Date(Date.now() - 30 * 86_400_000));
    const to = ymd(new Date(Date.now() + 2 * 86_400_000));
    const sales = await dataOf<{ totals: { commission: number; bookings: number } }>(await page.request.get(`/api/v2/reports/sales?from=${from}&to=${to}`));
    expect(sales.totals.commission).toBe(103);
  });
});
