/**
 * The admin dashboard (/agency/overview) and the branch manager's view (/branch-overview).
 *
 * Real and tested here: the Next departures card (live data: the six closest to travel) and the access rules below. The rest of
 * the money-first redesign (profit tiles and the /stats figures, Team sales table, target card, the removed older cards, alert
 * strip, balances, activity, export, branch picker) is covered in admin-dashboard-money-first.spec.ts.
 * Scope is fail closed: the agency admin sees their own agency only; a platform admin without an agency gets a 403 and a
 * clear message; a branch manager, agent or homeworker has no agency overview.
 */
import { ukAddDays, ukDateString, ukStartOfDay, ukStartOfMonth } from "../../server/v2/utils/london-dates";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { londonAt } from "../helpers/london";
import { setLegacyPaid } from "../helpers/balances";
import { queryRows, seedPlatformAdmin, TEST_PASSWORD } from "../helpers/seed";
import { seedBooking, workWorld } from "../helpers/work";

const MIN = 60_000;
const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);

test.describe("departures and balances (live)", () => {
  test("the card lists the six departures closest to travel from today on (lost, past and other agencies' left out, no 14 day cut-off), and its cells and action follow the ticks", async ({ page }) => {
    const w = await workWorld(page);
    const today = new Date();
    const dayKey = (n: number) => ukDateString(ukAddDays(today, n));
    const world = (userId: string, clientId: string) => ({ agency: w.agency, userId, clientId, clientSurname: "" });
    await signIn(page, w.agent.email);
    const mk = async (title: string, n: number) => {
      const c = await apiCreateClient(page.request);
      const b = await seedBooking(page.request, world(w.agent.id, c.id), { title, packageCommission: 100, createdAt: new Date(), travelDate: dayKey(n) });
      return { ...b, client: c, name: `Cora ${c.surename}` };
    };
    const dToday = await mk("Departs today", 0);
    const d7 = await mk("Departs in 7", 7);
    const d14 = await mk("Departs in 14", 14);
    const d15 = await mk("Departs in 15", 15);
    const d30 = await mk("Departs in 30", 30);
    const d60 = await mk("Departs in 60", 60);
    const dPast = await mk("Departed yesterday", -1);
    const dLost = await mk("Lost booking", 3);
    await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [dLost.bookingId]);
    // Another shop of the same agency: part of the agency card. Another agency: never.
    await signIn(page, w.agent2.email);
    const c2 = await apiCreateClient(page.request);
    const shop2 = await seedBooking(page.request, world(w.agent2.id, c2.id), { title: "Shop two departure", packageCommission: 50, createdAt: new Date(), travelDate: dayKey(2) });
    await signIn(page, w.foreign.agent.email);
    const fc = await apiCreateClient(page.request);
    const foreign = await seedBooking(page.request, { agency: { ...w.agency, orgId: w.foreign.orgId, branchId: w.foreign.branchId }, userId: w.foreign.agent.id, clientId: fc.id, clientSurname: "" }, { title: "Foreign departure", packageCommission: 50, createdAt: new Date(), travelDate: dayKey(1) });

    await signIn(page, w.admin.email);
    await page.goto("/agency/overview");
    const card = page.getByTestId("card-departures");
    await expect(card).toBeVisible();
    const row = (id: string) => card.getByTestId(`row-departure-${id}`);
    await expect(row(dToday.bookingId)).toBeVisible();
    await expect(row(d7.bookingId)).toBeVisible();
    await expect(row(d14.bookingId)).toBeVisible();
    await expect(row(shop2.bookingId)).toBeVisible();
    // Day 15 and day 30 are in (the 14 day window is gone); of the seven live upcoming trips the seventh (day 60) is not shown.
    await expect(row(d15.bookingId)).toBeVisible();
    await expect(row(d30.bookingId)).toBeVisible();
    for (const out of [d60, dPast, dLost, foreign]) await expect(row(out.bookingId)).toHaveCount(0);
    await expect(card.locator('[data-testid^="row-departure-"]')).toHaveCount(6);
    // Soonest first: today, shop two (2 days), 7, 14, 15, 30.
    expect(await card.locator('[data-testid^="row-departure-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")))).toEqual(
      [dToday, shop2, d7, d14, d15, d30].map((d) => `row-departure-${d.bookingId}`),
    );
    await expect(card.getByRole("heading", { name: "Next departures" })).toBeVisible();
    await expect(card.getByTestId("link-departures-list")).toHaveAttribute("href", "/agency/departures");
    // Nothing ticked yet: six trips, all six need something.
    await expect(card).toContainText("Closest to departure · 6 trips · 6 need something");
    await expect(row(dToday.bookingId)).toContainText(dToday.name);
    // Cells after the date and name: Paid, Tickets, Passports.
    await expect(row(dToday.bookingId).locator("td").nth(2)).toHaveText("Not paid");
    await expect(row(dToday.bookingId).locator("td").nth(4)).toHaveText("Missing");
    await expect(card.getByTestId(`button-departure-action-${dToday.bookingId}`)).toHaveText("Chase balance");

    // Tick passport info on the first departure, and everything (paid, passport, tickets) on the second.
    // "Fully paid" is no longer a tick (payments are recorded on Balances): that one is written as the old tick row.
    const tick = async (id: string, key: string, value = true) => {
      if (key === "fullyPaid") return setLegacyPaid(id, value);
      expect((await page.request.patch(`/api/v2/departures/${id}/checks`, { data: { key, value } })).status()).toBe(200);
    };
    await tick(dToday.bookingId, "passportInfo");
    for (const key of ["fullyPaid", "passportInfo", "ticketsInHouse", "checkIn", "ticketsPickUp", "completed"]) await tick(d7.bookingId, key);
    await page.reload();
    await expect(row(dToday.bookingId).locator("td").nth(4).getByLabel("Done")).toBeVisible();
    await expect(row(dToday.bookingId).locator("td").nth(2)).toHaveText("Not paid");
    for (const n of [2, 3, 4]) await expect(row(d7.bookingId).locator("td").nth(n).getByLabel("Done")).toBeVisible();
    await expect(card.getByTestId(`button-departure-action-${d7.bookingId}`)).toHaveCount(0);
    await expect(row(shop2.bookingId).locator("td").nth(4)).toHaveText("Missing");
    await expect(card).toContainText("Closest to departure · 6 trips · 5 need something");
  });

  test("a branch manager sees only their shop's departures through the API, an agent is refused, and another agency's admin sees none of ours", async ({ page }) => {
    const w = await workWorld(page);
    const key = ukDateString(ukAddDays(new Date(), 2));
    await signIn(page, w.agent.email);
    const c1 = await apiCreateClient(page.request);
    const s1 = await seedBooking(page.request, { agency: w.agency, userId: w.agent.id, clientId: c1.id, clientSurname: "" }, { title: "S1", packageCommission: 10, createdAt: new Date(), travelDate: key });
    await signIn(page, w.agent2.email);
    const c2 = await apiCreateClient(page.request);
    const s2 = await seedBooking(page.request, { agency: w.agency, userId: w.agent2.id, clientId: c2.id, clientSurname: "" }, { title: "S2", packageCommission: 10, createdAt: new Date(), travelDate: key });

    const ids = async (email: string) => {
      await signIn(page, email);
      const res = await page.request.get("/api/v2/departures");
      return { status: res.status(), ids: res.status() === 200 ? (((await res.json()) as { data: { rows: { bookingId: string }[] } }).data.rows.map((r) => r.bookingId).sort()) : [] };
    };
    expect(await ids(w.manager1.email)).toEqual({ status: 200, ids: [s1.bookingId] });
    expect(await ids(w.manager2.email)).toEqual({ status: 200, ids: [s2.bookingId] });
    expect(await ids(w.admin.email)).toEqual({ status: 200, ids: [s1.bookingId, s2.bookingId].sort() });
    expect((await ids(w.agent.email)).status).toBe(403);
    expect((await ids(w.homeworker.email)).status).toBe(403);
    expect(await ids(w.foreign.admin.email)).toEqual({ status: 200, ids: [] });
    // A manager cannot tick another shop's booking.
    await signIn(page, w.manager1.email);
    expect((await page.request.patch(`/api/v2/departures/${s2.bookingId}/checks`, { data: { key: "checkIn", value: true } })).status()).toBe(404);
  });
});

test.describe("who has an agency overview, and whose figures", () => {
  test("only the agency's own admin (or a platform admin inside an agency) can read it; every other role gets 403 and the page says so", async ({ page }) => {
    const w = await workWorld(page);
    for (const [who, email] of [
      ["branch manager", w.manager1.email],
      ["agent", w.agent.email],
      ["homeworker", w.homeworker.email],
      ["social media manager", w.smm.email],
    ] as const) {
      await signIn(page, email);
      for (const path of ["stats", "agents-performance?range=month", "branches-performance?range=month"]) {
        const res = await page.request.get(`/api/v2/organization-overview/${path}`);
        expect(res.status(), `${who} ${path} ${await res.text()}`).toBe(403);
      }
    }
    // The page itself: a manager is sent to the Access denied screen.
    await signIn(page, w.manager1.email);
    await page.goto("/agency/overview");
    await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible();
    await expect(page.getByTestId("section-profit-target")).toHaveCount(0);

    // The other agency's admin sees their own (empty) agency, not ours.
    await signIn(page, w.admin.email);
    const ours = await dataOf<{ organization: { name: string } | null }>(await page.request.get("/api/v2/organization-overview/stats"));
    await signIn(page, w.foreign.admin.email);
    const theirs = await dataOf<{ organization: { name: string } | null; kpis: { monthBookingsCount: number } }>(await page.request.get("/api/v2/organization-overview/stats"));
    expect(theirs.organization?.name).not.toBe(ours.organization?.name);
    expect(Number(theirs.kpis.monthBookingsCount)).toBe(0);
    // The removed Compare and Where-profit-comes-from endpoints are gone (not just forbidden).
    for (const gone of ["compare?period=month&against=prev", "profit-sources"]) {
      // No route answers any more. server/index.ts ends every unknown /api path in a JSON 404 ("Not found"); older builds fell
      // through to the app's HTML page. Either way: never a 2xx and never any figures.
      const res = await page.request.get(`/api/v2/organization-overview/${gone}`);
      expect(res.status(), gone).toBe(404);
      const body = await res.text();
      expect(body.trimStart().startsWith("{") ? JSON.parse(body) : {}, gone).toEqual(expect.not.objectContaining({ data: expect.anything() }));
      expect(body, gone).not.toMatch(/profit|commission/i);
    }
  });

  test("a platform admin with no agency in context is refused (403) and the page shows no figures", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const res = await page.request.get("/api/v2/organization-overview/stats");
    expect(res.status(), await res.text()).toBe(403);
    expect(await res.text()).toContain("Select an organisation first");
    const dep = await page.request.get("/api/v2/departures");
    expect(dep.status(), await dep.text()).toBe(403);
    await page.goto("/agency/overview");
    // The page shows the "needs an organisation" screen (a 403 is the expected answer, not a failure to load).
    await expect(page.getByTestId("organization-overview-no-org")).toBeVisible();
    await expect(page.getByTestId("organization-overview-error")).toHaveCount(0);
    await expect(page.getByTestId("section-profit-target")).toHaveCount(0);
    await expect(page.getByTestId("card-departures")).toHaveCount(0);
  });

  // Regression test: the dashboard used to read error.response.status while the shared axios interceptor re-throws an
  // Error with .status, so this screen could never appear and a platform admin saw "Couldn't load agency overview".
  test("a platform admin with no agency is told to open an agency from All Agencies", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    await page.goto("/agency/overview");
    const noOrg = page.getByTestId("organization-overview-no-org");
    await expect(noOrg).toBeVisible();
    await expect(noOrg).toContainText("This dashboard needs an organisation");
    await expect(noOrg).toContainText("open an agency from All Agencies");
    await expect(page.getByTestId("organization-overview-error")).toHaveCount(0);
  });
});

test.describe("the branch manager's own overview", () => {
  test("the branch overview shows this shop's month only: shop two's and another agency's bookings are left out", async ({ page }) => {
    const w = await workWorld(page);
    const monthStart = ukStartOfMonth(new Date());
    const world = (userId: string, clientId: string) => ({ agency: w.agency, userId, clientId, clientSurname: "" });
    // Noon (UK) on the 4th of this month and noon (UK) ten days before it began: well inside each month, built from a UK
    // date and clock time, so neither the server's zone nor a clock-change day can move them across a month line.
    const inMonth = londonAt(ukDateString(ukAddDays(monthStart, 3)), "12:00");
    const lastMonth = londonAt(ukDateString(ukAddDays(monthStart, -10)), "12:00");
    await signIn(page, w.agent.email);
    const c1 = await apiCreateClient(page.request);
    await seedBooking(page.request, world(w.agent.id, c1.id), { title: "Shop one in month", packageCommission: 300, transferCommission: 20, createdAt: inMonth });
    await seedBooking(page.request, world(w.agent.id, c1.id), { title: "Shop one last month", packageCommission: 777, createdAt: lastMonth });
    await signIn(page, w.agent2.email);
    const c2 = await apiCreateClient(page.request);
    await seedBooking(page.request, world(w.agent2.id, c2.id), { title: "Shop two in month", packageCommission: 5000, createdAt: inMonth });

    await signIn(page, w.manager1.email);
    await page.goto("/branch-overview");
    await expect(page.getByTestId("branch-overview-kpi-grid")).toBeVisible();
    await expect(page.getByTestId("stat-value-month")).toHaveText(gbp(320));
    await expect(page.getByTestId("stat-value-total-bookings")).toHaveText("1");

    await signIn(page, w.manager2.email);
    await page.goto("/branch-overview");
    await expect(page.getByTestId("stat-value-month")).toHaveText(gbp(5000));
    await expect(page.getByTestId("stat-value-total-bookings")).toHaveText("1");
  });

  // Owner decision: the branch overview's Today, Week and Month are UK (Europe/London) days, like every other dashboard,
  // whatever zone the server runs in. (The unit test getBranchOverviewWindows pins the 23:30 / 00:30 boundary by hand.)
  test("the branch overview's Today starts at UK midnight: a booking at 23:30 yesterday (UK) is not today's", async ({ page }) => {
    const w = await workWorld(page);
    const todayStart = ukStartOfDay(new Date());
    await signIn(page, w.agent.email);
    const c1 = await apiCreateClient(page.request);
    const world = { agency: w.agency, userId: w.agent.id, clientId: c1.id, clientSurname: "" };
    await seedBooking(page.request, world, { title: "Late yesterday", packageCommission: 111, createdAt: new Date(todayStart.getTime() - 30 * MIN) });
    await seedBooking(page.request, world, { title: "Early today", packageCommission: 22, createdAt: new Date(todayStart.getTime() + 30 * MIN) });
    await signIn(page, w.manager1.email);
    await page.goto("/branch-overview");
    await expect(page.getByTestId("branch-overview-kpi-grid")).toBeVisible();
    await expect(page.getByTestId("stat-value-today")).toHaveText("£22");
  });
});
