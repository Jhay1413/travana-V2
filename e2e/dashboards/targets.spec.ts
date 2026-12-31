/**
 * The Targets page (/agency/targets, org admin; Sales > Targets): one page with the year switch, the five headline figures,
 * "Targets by month" (Shops / Shop agents / Homeworkers; View and Measure switches), "Set a target", Needs attention,
 * Against pace and Change history.
 *
 * Covered: who may use the page and its API; the month grid (rows in the right groups, past-month actuals and their tooltip,
 * the year cell, "no target", months still to come showing their target, LOST bookings and test deals / inactive bookings left out, a live booking on a switched-off deal counted); the Bookings measure and the View switch; the
 * headline figures for this year and next year; the editor (By season / Evenly / Last year +10%, editing one month, Save and
 * reloading, the change history, Reset); a bookings target that is worked out, never typed (editor line, basis, no-bookings message, API refusal); a shop saved while its agents fall short; all zeros turning a row
 * back to "not set"; the homeworker bonus panel, bonus / stretch persistence and an admin override that keeps the owner's own
 * figure, its note and "Undo to their own figure"; Needs attention and Against pace; the old deep links; the branch-manager and homeworker pages; and that the admin
 * dashboard and Forwards read a shop target changed here; and break-even per shop per month (typed in a shop row's editor, even split and check
 * line, chip, grid sub-line, month tooltip and Change history, removal by zeroing every month, break-even above the target, switching between
 * two shops' editors, shop rows only, the Company sum, API refusals).
 *
 * Not covered here (see docs/e2e-test-coverage.md): clock-change days, a very large agency, dark mode, a deactivated member
 * who still carries a target.
 */
import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { acceptInviteViaApi, inviteViaApi } from "../helpers/flows";
import { queryRows, seedAgency, seedPlatformAdmin, TEST_PASSWORD, uniqueEmail } from "../helpers/seed";
import { sharedWorld } from "../helpers/shared-world";
import {
  BE_SHOP1_MONTH,
  BE_SHOP2_MONTH,
  bookingsFor,
  londonNow,
  MONTH_FULL,
  MONTH_SHORT,
  SAVED_TEXT,
  agencySum,
  editRow,
  editorMonths,
  expectEditorMonths,
  flat,
  gbp,
  gridApi,
  openTargets,
  paceOf,
  proportional,
  seedBreakEvenWorld,
  seedStretchedWorld,
  seedTargetsWorld,
  shopBreakEvenRows,
  short,
  signedPct,
  sum,
  typeInto,
  ytd,
  type RowFacts,
  type TargetsWorld,
} from "../helpers/targets";

test.describe.configure({ timeout: 180_000 });

/** Row text for the "% of target" wording of a year cell. */
const pctOf = (done: number, annual: number): number => Math.round((done / annual) * 100);

async function world(page: Page): Promise<TargetsWorld> {
  return seedTargetsWorld(page);
}

const row = (page: Page, r: RowFacts) => page.getByTestId(`targets-row-${r.key}`);
const cell = (page: Page, r: RowFacts, month: number) => page.getByTestId(`targets-cell-${r.key}-${month}`);

/* ======================================================================================= */

test.describe("who may use the page and the API", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("the org admin sees the page with its sections in order and no console errors", { tag: "@smoke" }, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("ERR_BLOCKED_BY_CLIENT")) problems.push(`console.error: ${m.text()}`);
    });
    const t = await shared.use(page);
    await openTargets(page);
    await expect(page.getByTestId("targets-title")).toHaveText("Targets for agents, shops and homeworkers");
    for (const id of ["targets-hero", "targets-grid", "targets-editor", "targets-attention", "targets-pace", "targets-history"]) await expect(page.getByTestId(id), id).toBeVisible();
    const top = (id: string) => page.getByTestId(id).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    const order = [await top("targets-hero"), await top("targets-grid"), await top("targets-editor"), await top("targets-attention"), await top("targets-pace"), await top("targets-history")];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    await expect(page.getByTestId("targets-no-org")).toHaveCount(0);
    expect((await page.request.get(`/api/v2/targets/grid?year=${t.year}`)).status()).toBe(200);
    expect((await page.request.get("/api/v2/targets/history?limit=6")).status()).toBe(200);
    expect(problems).toEqual([]);
  });

  test("a branch manager, an agent, a homeworker and a social media manager cannot open the page and get 403 from the grid, save and history endpoints", { tag: "@smoke" }, async ({ page }) => {
    const t = await shared.use(page);
    const body = { year: t.year, metric: "profit", kind: "shop", branchId: t.shop1.branchId, months: flat(1), stretchPercent: 10 };
    for (const [who, email] of [
      ["branch manager", t.w.manager1.email],
      ["agent", t.w.agent.email],
      ["homeworker", t.w.homeworker.email],
      ["social media manager", t.w.smm.email],
    ] as const) {
      await signIn(page, email);
      expect((await page.request.get(`/api/v2/targets/grid?year=${t.year}`)).status(), `${who} grid`).toBe(403);
      expect((await page.request.get("/api/v2/targets/history?limit=6")).status(), `${who} history`).toBe(403);
      const put = await page.request.put("/api/v2/targets/grid/row", { data: body });
      expect(put.status(), `${who} save ${await put.text()}`).toBe(403);
    }
    // Nothing was written by those refused saves.
    const rows = await queryRows<{ n: string }>(`select count(*)::text as n from shop_target_table where branch_id = $1 and year = $2 and target_amount = 1`, [t.shop1.branchId, t.year]);
    expect(rows[0].n).toBe("0");
    for (const email of [t.w.manager1.email, t.w.agent.email, t.w.homeworker.email]) {
      await signIn(page, email);
      await page.goto("/agency/targets");
      // Wait for the access-denied page itself, so the absence checks below cannot pass before anything has rendered.
      await expect(page.getByRole("heading", { name: /403.*Access denied/ })).toBeVisible();
      await expect(page.getByTestId("targets-grid")).toHaveCount(0);
      await expect(page.getByTestId("targets-hero")).toHaveCount(0);
      await expect(page.getByTestId("targets-editor")).toHaveCount(0);
    }
    await page.context().clearCookies();
    expect([401, 403]).toContain((await page.request.get(`/api/v2/targets/grid?year=${t.year}`)).status());
  });

  test("another agency's admin sees only their own people and the API refuses a save for someone else's shop", async ({ page }) => {
    const t = await shared.use(page);
    await signIn(page, t.w.foreign.admin.email);
    const theirs = await gridApi(page, t.year);
    expect(theirs.rows.map((r) => r.key)).not.toContain(t.shop1.key);
    expect(theirs.rows.map((r) => r.key)).not.toContain(t.ann.key);
    const res = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "shop", branchId: t.shop1.branchId, months: flat(1), stretchPercent: 10 } });
    expect(res.status()).toBe(404);
    const mine = await queryRows<{ n: string }>(`select count(*)::text as n from shop_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]);
    expect(Number(mine[0].n)).toBe(12); // the seeded year, untouched
  });

  test("a platform admin with no agency selected sees the 'needs an organisation' card and the API says 403", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const year = new Date().getUTCFullYear();
    expect((await page.request.get(`/api/v2/targets/grid?year=${year}`)).status()).toBe(403);
    expect((await page.request.get("/api/v2/targets/history?limit=6")).status()).toBe(403);
    await page.goto("/agency/targets");
    const noOrg = page.getByTestId("targets-no-org");
    await expect(noOrg).toBeVisible();
    await expect(noOrg).toContainText("This page needs an organisation");
    await expect(page.getByTestId("targets-page")).toBeVisible();
    for (const id of ["targets-grid", "targets-editor", "targets-history"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  });

  test("the old deep links (/agency/targets/allocate, /agents, /shops) show the same page", async ({ page }) => {
    await shared.use(page);
    for (const path of ["/agency/targets/allocate", "/agency/targets/agents", "/agency/targets/shops", "/agency/targets/homeworkers"]) {
      await openTargets(page, path);
      await expect(page.getByTestId("targets-hero"), path).toBeVisible();
      await expect(page.getByTestId("targets-editor"), path).toBeVisible();
    }
  });
});

/* ======================================================================================= */
test.describe("the month grid, this year, profit", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("shops, shop agents and homeworkers sit in their groups with the right sub-lines", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    const shopGroup = page.getByTestId("targets-group-shop");
    const agentGroup = page.getByTestId("targets-group-agent");
    const hwGroup = page.getByTestId("targets-group-homeworker");
    await expect(shopGroup).toContainText("SHOPS");
    await expect(agentGroup).toContainText("SHOP AGENTS");
    await expect(hwGroup).toContainText("HOMEWORKERS");
    for (const r of [t.shop1, t.shop2]) {
      await expect(shopGroup.getByTestId(`targets-row-${r.key}`)).toBeVisible();
      await expect(agentGroup.getByTestId(`targets-row-${r.key}`)).toHaveCount(0);
    }
    for (const r of [t.ann, t.bea, t.sam]) {
      await expect(agentGroup.getByTestId(`targets-row-${r.key}`), r.name).toBeVisible();
      await expect(shopGroup.getByTestId(`targets-row-${r.key}`)).toHaveCount(0);
    }
    await expect(hwGroup.getByTestId(`targets-row-${t.hana.key}`)).toBeVisible();
    await expect(agentGroup.getByTestId(`targets-row-${t.hana.key}`)).toHaveCount(0);
    // The pure social media manager is not a person with a target.
    await expect(agentGroup.getByText("Sia Social")).toHaveCount(0);

    // Sub-lines: a shop says how many agents it lists, an agent says their shop, a homeworker says "Homeworker".
    await expect(row(page, t.shop2).getByRole("rowheader")).toContainText(t.shop2Name);
    await expect(row(page, t.shop2).getByRole("rowheader")).toContainText("1 agent"); // Sam only: a shop lists its sellers, and Max the manager does not sell
    const shop1Agents = await agentGroup.getByRole("rowheader").filter({ hasText: t.shop1Name }).count();
    expect(shop1Agents).toBeGreaterThanOrEqual(2); // Ann and Bea at least; the admin and managers do not sell, so they have no row
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText(`${shop1Agents} agents`);
    await expect(row(page, t.ann).getByRole("rowheader")).toContainText(t.shop1Name);
    await expect(row(page, t.sam).getByRole("rowheader")).toContainText(t.shop2Name);
    await expect(row(page, t.hana).getByRole("rowheader")).toContainText("Homeworker");
    await expect(row(page, t.hana).getByRole("rowheader")).toContainText("Hana Homeworker");
  });

  test("the Company row sits on top of the Company view: shops plus homeworkers, read-only, same figures as the headline, and only under the Company view", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    const group = page.getByTestId("targets-group-company");
    await expect(group).toContainText("COMPANY");
    const rowEl = page.getByTestId("targets-row-company");
    await expect(rowEl.getByRole("rowheader")).toContainText("Company");
    await expect(rowEl.getByRole("rowheader")).toContainText("Shops plus homeworkers");
    // On top: the first group in the table.
    await expect(page.locator("[data-testid^='targets-group-']").first()).toHaveAttribute("data-testid", "targets-group-company");
    // Read-only: no Edit link, no Who chip.
    await expect(page.getByTestId("targets-edit-company")).toHaveCount(0);
    await expect(page.getByTestId("targets-who-company")).toHaveCount(0);
    // Figures: shops + homeworkers (agents are inside their shop).
    const m = t.month;
    const name = MONTH_SHORT[m - 1];
    const done = agencySum(t, (r) => r.profit[m - 1]);
    const planned = agencySum(t, (r) => r.profitTarget[m - 1]);
    await expect(page.getByTestId(`targets-cell-company-${m}`)).toContainText(gbp(done));
    await expect(page.getByTestId(`targets-cell-company-${m}`)).toHaveAttribute("title", `${name} so far: ${gbp(done)} of ${gbp(planned)} (${Math.round((done / planned) * 100)}%)`);
    const annual = agencySum(t, (r) => sum(r.profitTarget));
    const ytdDone = agencySum(t, (r) => ytd(r.profit, m));
    await expect(page.getByTestId("targets-yearcell-company")).toContainText(`${Math.round((ytdDone / annual) * 100)}% of ${short(annual)}`);
    // The same year target as the headline.
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText(gbp(annual));
    // Bookings measure: the sum of the shops' and homeworker's worked-out bookings year targets.
    await page.getByTestId("targets-measure-bookings").click();
    await expect(page.getByTestId("targets-yearcell-company")).toContainText(`% of ${agencySum(t, (r) => r.bookingsYear)}`);
    // Not in the other cards, and only under the Company view.
    await expect(page.getByTestId("targets-attention").getByText("Company", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("targets-pace").getByText("Company", { exact: true })).toHaveCount(0);
    for (const view of ["agent", "shop", "homeworker"] as const) {
      await page.getByTestId(`targets-view-${view}`).click();
      await expect(page.getByTestId("targets-group-company"), view).toHaveCount(0);
    }
    await page.getByTestId("targets-view-all").click();
    await expect(page.getByTestId("targets-group-company")).toHaveCount(1);
  });

  test("the view buttons read Company, Shops, Agents, Homeworkers in that order and Company is selected by default", async ({ page }) => {
    await shared.use(page);
    await openTargets(page);
    const buttons = page.getByRole("group", { name: "Show" }).getByRole("button");
    await expect(buttons).toHaveText(["Company", "Shops", "Agents", "Homeworkers"]);
    await expect(page.getByTestId("targets-view-all")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("targets-group-company")).toHaveCount(1);
  });

  test("this month's cell shows the seeded actual, LOST bookings, test deals and inactive bookings do not count (a live booking on a switched-off deal does), and the tooltip reads 'X of Y (Z%)'", { tag: "@smoke" }, async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    const m = t.month;
    const name = MONTH_SHORT[m - 1];
    // Ann: 200. The LOST booking worth 120 is gone and does not help her; the 999 test deal and the 888 inactive booking are left out too.
    expect(t.ann.profit[m - 1]).toBe(200);
    await expect(cell(page, t.ann, m)).toContainText("£200");
    await expect(cell(page, t.ann, m)).toHaveAttribute("title", `${name} so far: £200 of £500 (40%)`);
    await expect(cell(page, t.shop1, m)).toContainText("£200");
    await expect(cell(page, t.shop1, m)).toHaveAttribute("title", `${name} so far: £200 of £1,000 (20%)`);
    // Sam: 50 + a live booking of 30 on a deal switched off by a lost quote = 80. The booking itself is live, so it counts.
    expect(t.sam.profit[m - 1]).toBe(80);
    await expect(cell(page, t.sam, m)).toHaveAttribute("title", `${name} so far: £80 of £50 (160%)`);
    expect(t.sam.bookings[m - 1]).toBe(2);
    const off = await queryRows<{ active: boolean }>(`select is_active as active from transaction where id = (select transaction_id from booking_table where id = $1)`, [t.switchedOff]);
    expect(off[0].active).toBe(false);
    await expect(cell(page, t.hana, m)).toHaveAttribute("title", `${name} so far: £40 of £400 (10%)`);
    // The excluded bookings (including the LOST one) are real rows in the database.
    const left = await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where id in ($1, $2, $3)`, [t.excluded.test, t.excluded.inactive, t.excluded.lost]);
    expect(left[0].n).toBe("3");
    const lost = await queryRows<{ s: string }>(`select booking_status::text as s from booking_table where id = $1`, [t.excluded.lost]);
    expect(lost[0].s).toBe("LOST");
    // Nothing for Bea.
    await expect(cell(page, t.bea, m)).toContainText("£0");
  });

  test("a past month's cell shows the seeded actual and its tooltip (including a month that beat its target)", async ({ page }) => {
    test.skip(londonNow().month === 1, "January has no past month in the current year");
    const t = await shared.use(page);
    await openTargets(page);
    const p = t.pm;
    const name = MONTH_SHORT[p - 1];
    await expect(cell(page, t.ann, p)).toContainText("£300");
    await expect(cell(page, t.ann, p)).toHaveAttribute("title", `${name}: £300 of £500 (60%)`);
    await expect(cell(page, t.shop1, p)).toHaveAttribute("title", `${name}: £300 of £1,000 (30%)`);
    await expect(cell(page, t.shop2, p)).toHaveAttribute("title", `${name}: £80 of £500 (16%)`);
    await expect(cell(page, t.sam, p)).toHaveAttribute("title", `${name}: £80 of £50 (160%)`); // above target
    await expect(cell(page, t.hana, p)).toHaveAttribute("title", `${name}: £60 of £400 (15%)`);
    // A month with nothing in it still reads as a figure against the target.
    if (p >= 2) await expect(cell(page, t.ann, p - 1)).toHaveAttribute("title", `${MONTH_SHORT[p - 2]}: £0 of £500 (0%)`);
  });

  test("a month still to come shows its target figure (no progress line) with a target tooltip; a row without a target keeps a dash", async ({ page }) => {
    test.skip(londonNow().month === 12, "December has no month still to come");
    const t = await shared.use(page);
    await openTargets(page);
    const next = t.month + 1;
    const name = MONTH_SHORT[next - 1];
    await expect(cell(page, t.ann, next)).toContainText("£500");
    await expect(cell(page, t.ann, next)).toHaveAttribute("title", `${name} target: £500`);
    await expect(cell(page, t.ann, next).locator(".sr-only")).toHaveText("target"); // screen readers can tell it is a target
    await expect(cell(page, t.ann, next).locator("span").first()).toHaveClass(/4B5563/); // muted, like a plan figure
    await expect(cell(page, t.shop1, next)).toContainText(short(1000));
    await expect(cell(page, t.shop1, next)).toHaveAttribute("title", `${name} target: £1,000`);
    // A plan figure has no progress line, unlike this month and past months.
    await expect(cell(page, t.ann, next).locator("span[aria-hidden='true'] > span")).toHaveCount(0);
    await expect(cell(page, t.ann, t.month).locator("span[aria-hidden='true'] > span")).toHaveCount(1);
    await expect(cell(page, t.bea, next)).toContainText("—");
    await expect(cell(page, t.bea, next)).toHaveAttribute("title", `${name}: no target set`);
    // The same for the Bookings measure.
    await page.getByTestId("targets-measure-bookings").click();
    await expect(cell(page, t.ann, next)).toHaveAttribute("title", `${name} target: ${t.ann.bookingsTarget[next - 1]} bookings`);
    await expect(cell(page, t.ann, next).locator("span").first()).toHaveText(String(t.ann.bookingsTarget[next - 1]));
    await expect(cell(page, t.bea, next).locator("span").first()).toHaveText("—");
  });

  test("this month and past months still show the actual with a progress line (only months to come show the target)", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await expect(cell(page, t.ann, t.month).locator("span").first()).toHaveText("£200");
    await expect(cell(page, t.ann, t.month).locator("span[aria-hidden='true'] > span")).toHaveCount(1);
    if (t.hasPast) {
      await expect(cell(page, t.ann, t.pm).locator("span").first()).toHaveText("£300");
      await expect(cell(page, t.ann, t.pm).locator("span[aria-hidden='true'] > span")).toHaveCount(1);
    }
  });

  test("the year cell shows year to date and '% of target'; a row with no target says 'no target'", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    for (const [r, annual] of [
      [t.shop1, 12000],
      [t.shop2, 6000],
      [t.ann, 6000],
      [t.sam, 600],
      [t.hana, 4800],
    ] as const) {
      const done = ytd(r.profit, t.month);
      await expect(page.getByTestId(`targets-yearcell-${r.key}`), r.name).toContainText(short(done));
      await expect(page.getByTestId(`targets-yearcell-${r.key}`), r.name).toContainText(`${pctOf(done, annual)}% of ${short(annual)}`);
    }
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText("£0");
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText("no target");
    await expect(cell(page, t.bea, t.month)).toHaveAttribute("title", `${MONTH_SHORT[t.month - 1]}: £0, no target set`);
  });

  test("the grid figures are the same as the API's", async ({ page }) => {
    const t = await shared.use(page);
    const grid = await gridApi(page, t.year);
    expect(grid.currentYear).toBe(t.year);
    expect(grid.currentMonth).toBe(t.month);
    for (const r of [t.shop1, t.shop2, t.ann, t.bea, t.sam, t.hana]) {
      const api = grid.rows.find((x) => x.key === r.key);
      expect(api, r.name).toBeDefined();
      expect(api?.profit.actual, `${r.name} profit`).toEqual(r.profit);
      expect(api?.bookings.actual, `${r.name} bookings`).toEqual(r.bookings);
      expect(api?.profit.target, `${r.name} profit target`).toEqual(sum(r.profitTarget) > 0 ? r.profitTarget : null);
      expect(api?.bookings.target, `${r.name} bookings target`).toEqual(sum(r.bookingsTarget) > 0 ? r.bookingsTarget : null);
      expect(api?.bookings.yearTarget, `${r.name} bookings year target`).toBe(r.bookingsYear > 0 ? r.bookingsYear : null);
      expect(api?.bookings.average.bookingsCounted, `${r.name} bookings counted`).toBe(r.bookingsCounted);
      expect(api?.bookings.average.profitPerBooking === null ? null : Math.round((api?.bookings.average.profitPerBooking as number) * 100) / 100, `${r.name} average`).toBe(r.average === null ? null : Math.round(r.average * 100) / 100);
    }
    // Next year has no actuals yet.
    const next = await gridApi(page, t.year + 1);
    for (const r of next.rows) expect(r.profit.actual).toEqual(flat(0));
    // LOST bookings are left out of this month's actuals (Ann 200 not 320, one booking not two), on the grid and on the year view.
    const m = t.month - 1;
    for (const r of [t.ann, t.shop1]) {
      const api = grid.rows.find((x) => x.key === r.key);
      expect(api?.profit.actual[m], `${r.name} profit`).toBe(200); // not 320
      expect(api?.bookings.actual[m], `${r.name} bookings`).toBe(1); // not 2
    }
    // The year view behind /branch/targets and /my-targets agrees (admin sees the whole business).
    const year = await dataOf<{ business: { actual: number[] } | null; agents: { userId: string; actual: number[] }[] }>(await page.request.get(`/api/v2/targets/year?year=${t.year}`));
    expect(year.agents.find((a) => a.userId === t.w.agent.id)?.actual[m]).toBe(200);
    expect(year.business?.actual[m]).toBe(t.ann.profit[m] + t.sam.profit[m] + t.hana.profit[m]);
  });
});

/* ======================================================================================= */
test.describe("the Measure and View switches", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("Bookings shows booking counts, bookings targets and their tooltips; the year cell counts bookings", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId("targets-measure-bookings").click();
    await expect(page.getByTestId("targets-measure-bookings")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("targets-measure-profit")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("targets-grid-sub")).toContainText("Bookings each month");
    const m = t.month;
    const name = MONTH_SHORT[m - 1];
    // Ann: one booking this month (the LOST one does not count), none of the excluded ones. Each target is that row's profit
    // target over its own average profit per booking, rounded up (worked out in the helper).
    expect(t.ann.bookings[m - 1]).toBe(1);
    for (const r of [t.ann, t.shop1, t.hana, t.sam, t.shop2]) {
      const goal = r.bookingsTarget[m - 1];
      await expect(cell(page, r, m), r.name).toHaveAttribute("title", `${name} so far: ${r.bookings[m - 1]} bookings of ${goal} bookings (${Math.round((r.bookings[m - 1] / goal) * 100)}%)`);
    }
    await expect(cell(page, t.ann, m).locator("span").first()).toHaveText("1");
    for (const r of [t.shop1, t.ann, t.hana, t.sam, t.shop2]) {
      const done = ytd(r.bookings, m);
      await expect(page.getByTestId(`targets-yearcell-${r.key}`), r.name).toContainText(`${pctOf(done, r.bookingsYear)}% of ${r.bookingsYear}`);
    }
    // The year figure is worked out from the year's profit target, so it can be a little under the months added up.
    expect(t.ann.bookingsYear).toBeLessThanOrEqual(sum(t.ann.bookingsTarget));
    // Nobody typed these: Bea has no bookings and no profit target.
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText("no bookings target yet");
    // Back to Profit.
    await page.getByTestId("targets-measure-profit").click();
    await expect(cell(page, t.ann, m)).toHaveAttribute("title", `${name} so far: £200 of £500 (40%)`);
  });

  test("the View switch shows only the chosen group, and Company brings them back", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    const groups = ["shop", "agent", "homeworker"] as const;
    for (const view of ["shop", "agent", "homeworker"] as const) {
      await page.getByTestId(`targets-view-${view}`).click();
      await expect(page.getByTestId(`targets-view-${view}`)).toHaveAttribute("aria-pressed", "true");
      for (const g of groups) await expect(page.getByTestId(`targets-group-${g}`), `${view} view, group ${g}`).toHaveCount(g === view ? 1 : 0);
    }
    await page.getByTestId("targets-view-homeworker").click();
    await expect(row(page, t.hana)).toBeVisible();
    await expect(row(page, t.ann)).toHaveCount(0);
    await page.getByTestId("targets-view-all").click();
    for (const g of groups) await expect(page.getByTestId(`targets-group-${g}`)).toHaveCount(1);
    await expect(row(page, t.ann)).toBeVisible();
  });
});

/* ======================================================================================= */
test.describe("the headline figures", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("this year: company target is shops + homeworkers, achieved so far, against pace, on pace and this month", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await expect(page.getByTestId(`targets-year-${t.year}`)).toHaveAttribute("aria-pressed", "true");
    const withTarget = [t.shop1, t.shop2, t.ann, t.sam, t.hana];
    const target = agencySum(t, (r) => sum(r.profitTarget));
    expect(target).toBe(22800); // 12,000 + 6,000 + 4,800: shop agents are inside their shop, so they are not added
    const achieved = agencySum(t, (r) => ytd(r.profit, t.month));
    const pace = agencySum(t, (r) => paceOf(r.profitTarget, t));
    const onPace = withTarget.filter((r) => ytd(r.profit, t.month) >= paceOf(r.profitTarget, t)).length;
    const monthDone = agencySum(t, (r) => r.profit[t.month - 1]);
    const monthTarget = agencySum(t, (r) => r.profitTarget[t.month - 1]);

    await expect(page.getByTestId("targets-kpi-target-label")).toHaveText(`Company target ${t.year}`);
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText(gbp(target));
    await expect(page.getByTestId("targets-kpi-target-sub")).toHaveText("Shops plus homeworkers");
    await expect(page.getByTestId("targets-kpi-achieved-value")).toHaveText(gbp(achieved));
    await expect(page.getByTestId("targets-kpi-achieved-sub")).toHaveText(`${Math.round((achieved / target) * 100)}% of the year target`);
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveText(signedPct(achieved / pace));
    await expect(page.getByTestId("targets-kpi-on-pace-value")).toHaveText(`${onPace} of ${withTarget.length}`);
    await expect(page.getByTestId("targets-kpi-month-label")).toHaveText(`${MONTH_FULL[t.month - 1]} so far`);
    await expect(page.getByTestId("targets-kpi-month-value")).toHaveText(gbp(monthDone));
    await expect(page.getByTestId("targets-kpi-month-sub")).toHaveText(`of ${gbp(monthTarget)} this month`);
    // Behind the target the figure is shown in the "bad" colour (unless today is so early in January that they are ahead).
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveClass(achieved >= pace ? /6EE7B7/ : /FCA5A5/);
  });

  test("this year, Bookings: the company bookings target and what has been booked", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId("targets-measure-bookings").click();
    // The Company's bookings target is the sum of its rows' own worked-out year figures (shop 1, shop 2, the homeworker).
    const target = agencySum(t, (r) => r.bookingsYear);
    const achieved = agencySum(t, (r) => ytd(r.bookings, t.month));
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText(`${target} bookings`);
    await expect(page.getByTestId("targets-kpi-achieved-value")).toHaveText(`${achieved} bookings`);
    await expect(page.getByTestId("targets-kpi-month-sub")).toHaveText(`of ${agencySum(t, (r) => r.bookingsTarget[t.month - 1])} bookings this month`);
  });

  test("next year: target, change on this year, targets set X of Y, still to set, biggest month", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId(`targets-year-${t.year + 1}`).click();
    await expect(page.getByTestId(`targets-year-${t.year + 1}`)).toHaveAttribute("aria-pressed", "true");
    const next = agencySum(t, (r) => sum(r.nextProfitTarget));
    const thisYear = agencySum(t, (r) => sum(r.profitTarget));
    expect(next).toBe(13000); // shop 1: eleven months of 1,000 and a 2,000 March
    expect(thisYear).toBe(22800);
    await expect(page.getByTestId("targets-kpi-target-label")).toHaveText(`Company target ${t.year + 1}`);
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText("£13,000");
    await expect(page.getByTestId("targets-kpi-change-label")).toHaveText(`Change on ${t.year} target`);
    await expect(page.getByTestId("targets-kpi-change-value")).toHaveText(signedPct(next / thisYear)); // -43%
    await expect(page.getByTestId("targets-kpi-change-sub")).toHaveText("from £22,800");
    // Only profit targets can be set (a bookings target is worked out), so each row has one target to set; two are set: shop 1 and Ann.
    const rows = await page.locator('[data-testid^="targets-row-"]:not([data-testid="targets-row-company"])').count();
    await expect(page.getByTestId("targets-kpi-set-value")).toHaveText(`2 of ${rows}`);
    await expect(page.getByTestId("targets-kpi-unset-value")).toHaveText(String(rows - 2));
    await expect(page.getByTestId("targets-kpi-peak-value")).toHaveText("March");
    // Bookings measure: only shop 1 has a next-year profit target, so only it has a worked-out bookings target.
    await page.getByTestId("targets-measure-bookings").click();
    const nextBookings = agencySum(t, (r) => r.nextBookingsYear);
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText(`${nextBookings} bookings`);
    await expect(page.getByTestId("targets-kpi-change-value")).toHaveText(signedPct(nextBookings / agencySum(t, (r) => r.bookingsYear)));
    await expect(page.getByTestId("targets-kpi-peak-value")).toHaveText("March"); // the 2,000 March needs the most bookings
  });

  test("next year's grid lists the planned targets, with 'not set' for a row that has none", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId(`targets-year-${t.year + 1}`).click();
    await expect(page.getByTestId("targets-grid-sub")).toContainText(`Profit targets planned for ${t.year + 1}`);
    await expect(cell(page, t.shop1, 3)).toHaveAttribute("title", "Mar target: £2,000");
    await expect(cell(page, t.shop1, 3)).toContainText("£2.0k");
    await expect(cell(page, t.shop1, 1)).toContainText("£1.0k");
    await expect(page.getByTestId(`targets-yearcell-${t.shop1.key}`)).toContainText("£13.0k");
    await expect(page.getByTestId(`targets-yearcell-${t.shop1.key}`)).toContainText("year target");
    await expect(page.getByTestId(`targets-yearcell-${t.ann.key}`)).toContainText("£7.2k");
    await expect(page.getByTestId(`targets-yearcell-${t.shop2.key}`)).toContainText("—");
    await expect(page.getByTestId(`targets-yearcell-${t.shop2.key}`)).toContainText("not set");
    await expect(cell(page, t.shop2, 1)).toHaveAttribute("title", "Jan: no target set");
  });
});

/* ======================================================================================= */

test.describe("the headline figures, with every target shrunk (own world: it writes)", () => {
  test("a company ahead of its pace shows a plus sign and the 'good' colour, and everyone is on pace", async ({ page }) => {
    const t = await world(page);
    // Shrink every target to 5 a month so the seeded results are ahead of where the targets say they should be.
    const ids = [t.shop1.branchId, t.shop2.branchId, t.hana.branchId];
    await queryRows(`update shop_target_table set target_amount = 5 where branch_id = any($1::uuid[]) and year = $2`, [ids, t.year]);
    await queryRows(`update agent_target_table set target_amount = 5 where branch_id = any($1::uuid[]) and year = $2`, [ids, t.year]);
    for (const r of [t.shop1, t.shop2, t.ann, t.sam, t.hana]) r.profitTarget = flat(5);
    await openTargets(page);
    const achieved = agencySum(t, (r) => ytd(r.profit, t.month));
    const pace = agencySum(t, (r) => paceOf(r.profitTarget, t));
    expect(achieved).toBeGreaterThan(pace);
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveText(signedPct(achieved / pace));
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveText(/^\+\d+%$/);
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveClass(/6EE7B7/);
    await expect(page.getByTestId("targets-kpi-on-pace-value")).toHaveText("5 of 5");
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText(gbp(180)); // 3 rows x 12 x 5
    // Nobody is behind, so Needs attention holds no "behind pace" item.
    await expect(page.locator('[data-testid="targets-attention-item"][data-kind="behind"]')).toHaveCount(0);
  });
});
test.describe("the editor", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("Edit loads the row; a year target splits by season with the remainder in December, Evenly splits flat, and editing one month moves the total", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await editRow(page, t.bea.key);
    await expect(page.getByTestId("targets-editor-head")).toHaveText(`Bea Agentb · profit · ${t.year}`);
    await expect(page.getByTestId("targets-editor-type-badge")).toHaveText("Shop agent");
    await expect(page.getByTestId("targets-type-profit")).toHaveCount(0); // no Target type: only profit is typed
    await expect(page.getByTestId("targets-annual")).toHaveValue("");
    await expect(page.getByTestId("targets-stretch")).toHaveValue("10");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £0. Stretch target: £0.");
    await expect(page.getByTestId("targets-bonus")).toHaveCount(0);

    // 1,001 by season: the months are rounded, the left-over goes to December (91 rather than 92).
    await typeInto(page, "targets-annual", "1001");
    const seasonal = [104, 96, 88, 79, 75, 71, 67, 71, 79, 88, 92, 91];
    expect(sum(seasonal)).toBe(1001);
    await expectEditorMonths(page, seasonal);
    await expect(page.getByTestId("targets-split-seasonal")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £1,001. Stretch target: £1,101.");

    // Evenly: 83 a month and December takes the remainder.
    await page.getByTestId("targets-split-even").click();
    const even = [...Array<number>(11).fill(83), 88];
    expect(sum(even)).toBe(1001);
    await expectEditorMonths(page, even);
    await expect(page.getByTestId("targets-annual")).toHaveValue("1001");
    await page.getByTestId("targets-split-seasonal").click();
    await expectEditorMonths(page, seasonal);

    // Editing January from 104 to 200 moves the total (and the year box and the sentence) by 96.
    await typeInto(page, "targets-month-1", "200");
    await expect(page.getByTestId("targets-annual")).toHaveValue("1097");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £1,097. Stretch target: £1,207.");
    // A new total re-splits whatever was edited.
    await typeInto(page, "targets-annual", "12000");
    await expectEditorMonths(page, [1250, 1150, 1050, 950, 900, 850, 800, 850, 950, 1050, 1100, 1100]);
    await typeInto(page, "targets-stretch", "0");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £12,000.");
  });

  test("Last year +10% uses last year's actual shape and multiplies the total by 1.1", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId(`targets-year-${t.year + 1}`).click();
    await editRow(page, t.ann.key);
    await expect(page.getByTestId("targets-editor-head")).toHaveText(`Ann Agent · profit · ${t.year + 1}`);
    await expectEditorMonths(page, flat(600)); // her saved plan for next year: 7,200
    await page.getByTestId("targets-split-last").click();
    // 7,200 x 1.1 = 7,920, shared in the shape of her profit this year (300 last month, 200 this month).
    const expected = proportional(7920, t.ann.profit);
    expect(sum(expected)).toBe(7920);
    await expectEditorMonths(page, expected);
    expect(await editorMonths(page)).toEqual(expected);
    await expect(page.getByTestId("targets-annual")).toHaveValue("7920");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £7,920. Stretch target: £8,712.");
    await expect(page.getByTestId("targets-split-last")).toHaveAttribute("aria-pressed", "true");
  });

  test("with 'Last year +10%' chosen, typing a year target digit by digit keeps last year's shape (not everything in December)", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await page.getByTestId(`targets-year-${t.year + 1}`).click();
    await editRow(page, t.bea.key); // no target yet next year, so the box is empty
    await page.getByTestId("targets-split-last").click();
    const box = page.getByTestId("targets-annual");
    await box.click();
    await box.pressSequentially("7920", { delay: 30 }); // one key at a time, as a person types
    await expect(box).toHaveValue("7920");
    // Bea has no actuals and no plan last year, so the shape falls back to the seasonal one; the point is: it is spread, not dumped.
    const months = await editorMonths(page);
    expect(sum(months)).toBe(7920);
    expect(months[11]).toBeLessThan(7920 / 2);
    // Ann has an actual shape: type her total the same way.
    await editRow(page, t.ann.key);
    await page.getByTestId("targets-split-last").click();
    await box.click();
    await box.fill("");
    await box.pressSequentially("7920", { delay: 30 });
    expect(await editorMonths(page)).toEqual(proportional(7920, t.ann.profit));
  });

  test("Reset puts the saved figures back", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await editRow(page, t.ann.key);
    await expectEditorMonths(page, flat(500));
    await expect(page.getByTestId("targets-annual")).toHaveValue("6000");
    await typeInto(page, "targets-annual", "12345");
    await typeInto(page, "targets-stretch", "40");
    await typeInto(page, "targets-month-2", "7");
    expect(await editorMonths(page)).not.toEqual(flat(500));
    await page.getByTestId("targets-reset").click();
    await expectEditorMonths(page, flat(500));
    await expect(page.getByTestId("targets-annual")).toHaveValue("6000");
    await expect(page.getByTestId("targets-stretch")).toHaveValue("10");
    await expect(page.getByTestId("targets-saved")).toHaveText("");
  });

  test("changing 'Who' loads that row's saved profit figures", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    await editRow(page, t.ann.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("6000");
    await page.getByTestId(`targets-who-${t.hana.key}`).click();
    await expect(page.getByTestId("targets-editor-type-badge")).toHaveText("Homeworker");
    await expect(page.getByTestId("targets-annual")).toHaveValue("4800");
    await expect(page.getByTestId("targets-editor-head")).toHaveText(`Hana Homeworker · profit · ${t.year}`);
    await page.getByTestId(`targets-who-${t.shop1.key}`).click();
    await expect(page.getByTestId("targets-editor-type-badge")).toHaveText("Shop");
    await expect(page.getByTestId("targets-annual")).toHaveValue("12000");
  });
});

/* ======================================================================================= */
test.describe("saving", () => {
  test("Save persists a profit target and stretch %, the grid shows it, the saved message appears and the change history gets an entry; a reload keeps it", { tag: "@smoke" }, async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.bea.key);
    await typeInto(page, "targets-annual", "1001");
    await typeInto(page, "targets-stretch", "25");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-save-error")).toHaveCount(0);
    // The grid switches to the saved year and measure and shows the new target on Bea's row.
    await expect(page.getByTestId(`targets-year-${t.year}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("targets-measure-profit")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText(`0% of ${short(1001)}`);
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).not.toContainText("no target");
    // A new history entry: who, year, measure, amount.
    const first = page.getByTestId("targets-history-item").first();
    await expect(first).toContainText(`Bea Agentb: ${t.year} profit target set to £1,001`);
    await expect(first).toContainText("Olive Owner");
    // In the database.
    const stored = await queryRows<{ total: string; n: string }>(`select sum(target_amount)::text as total, count(*)::text as n from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.bea.branchId, t.w.agentB.id, t.year]);
    expect(Number(stored[0].total)).toBe(1001);
    expect(stored[0].n).toBe("12");

    // Reload: the grid and the editor have it.
    await openTargets(page);
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText(`% of ${short(1001)}`);
    await editRow(page, t.bea.key);
    await expectEditorMonths(page, [104, 96, 88, 79, 75, 71, 67, 71, 79, 88, 92, 91]);
    await expect(page.getByTestId("targets-stretch")).toHaveValue("25");
    await expect(page.getByTestId("targets-annual")).toHaveValue("1001");
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Bea Agentb: ${t.year} profit target set to £1,001`);
  });

  test("saving next year's target while looking at this year switches the grid to next year", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await page.getByTestId(`targets-year-${t.year + 1}`).click();
    await editRow(page, t.bea.key);
    await typeInto(page, "targets-annual", "2400");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId(`targets-year-${t.year + 1}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText("£2.4k");
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Bea Agentb: ${t.year + 1} profit target set to £2,400`);
    // This year's row for her is untouched.
    const thisYear = await queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where user_id = $1 and year = $2`, [t.w.agentB.id, t.year]);
    expect(thisYear[0].n).toBe("0");
  });

  test("a bookings target cannot be saved: the API refuses it (400) and nothing is written", async ({ page }) => {
    const t = await world(page);
    for (const [kind, row, userId] of [["shop", t.shop1, undefined], ["agent", t.ann, t.w.agent.id], ["homeworker", t.hana, t.w.homeworker.id]] as const) {
      const res = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "bookings", kind, branchId: row.branchId, userId, months: flat(5), stretchPercent: 10 } });
      expect(res.status(), `${kind}: ${await res.text()}`).toBe(400);
    }
    const left = await queryRows<{ n: string }>(`select count(*)::text as n from target_row_setting_table where branch_id = $1 and metric = 'bookings'`, [t.shop1.branchId]);
    expect(left[0].n).toBe("0");
    const history = await dataOf<{ items: { action: string }[] }>(await page.request.get("/api/v2/targets/history?limit=20"));
    expect(history.items.filter((i) => i.action === "targets.bookings.set")).toHaveLength(0);
  });

  test("the editor has no Target type: it shows the worked-out bookings target under the year target and recalculates as the months change", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.ann.key);
    await expect(page.getByTestId("targets-type-profit")).toHaveCount(0);
    await expect(page.getByTestId("targets-type-bookings")).toHaveCount(0);
    const info = page.getByTestId("targets-bookings-info");
    const avg = t.ann.average as number;
    await expect(info).toHaveText(`Bookings target: ${t.ann.bookingsYear} — ${gbp(6000)} ÷ ${gbp(avg)} average profit per booking (last 12 months)`);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", "12000");
    await expect(info).toHaveText(`Bookings target: ${bookingsFor(12000, avg)} — ${gbp(12000)} ÷ ${gbp(avg)} average profit per booking (last 12 months)`);
    await typeInto(page, "targets-annual", "");
    await expect(info).toHaveText("Bookings target: enter a profit target to see it.");
    // Nothing is saved by looking.
    const stored = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from agent_target_table where user_id = $1 and year = $2`, [t.w.agent.id, t.year]);
    expect(Number(stored[0].total)).toBe(6000);
  });

  test("a profit save changes the worked-out bookings target; Bookings view shows it with the basis, and the profit save is the only history entry", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.ann.key);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", "12000");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Ann Agent: ${t.year} profit target set to £12,000`);
    const avg = t.ann.average as number;
    const api = (await gridApi(page, t.year)).rows.find((r) => r.key === t.ann.key);
    expect(api?.bookings.yearTarget).toBe(bookingsFor(12000, avg));
    expect(api?.bookings.target).toEqual(flat(1000).map((v) => bookingsFor(v, avg)));
    await page.getByTestId("targets-measure-bookings").click();
    await expect(page.getByTestId("targets-bookings-basis")).toHaveText("Bookings targets are worked out from each profit target and that person's own average profit per booking over the last 12 months.");
    const counted = t.ann.bookingsCounted;
    await expect(page.getByTestId(`targets-yearcell-${t.ann.key}`)).toHaveAttribute(
      "title",
      `${bookingsFor(12000, avg)} bookings = ${gbp(12000)} ÷ ${gbp(avg)} average profit per booking (${counted} booking${counted === 1 ? "" : "s"}, last 12 months)`,
    );
  });

  test("a person with no bookings in the last 12 months has no bookings target: the grid, the editor and the shop chip say so", async ({ page }) => {
    const t = await world(page);
    const note = "No bookings target yet: no bookings in the last 12 months to work out an average.";
    const res = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "agent", branchId: t.bea.branchId, userId: t.w.agentB.id, months: flat(500), stretchPercent: 10 } });
    expect(res.status(), await res.text()).toBe(200);
    const bea = (await gridApi(page, t.year)).rows.find((r) => r.key === t.bea.key);
    expect(bea?.profit.target).toEqual(flat(500));
    expect(bea?.bookings).toMatchObject({ target: null, yearTarget: null, average: { profitPerBooking: null, bookingsCounted: 0 } });
    await openTargets(page);
    await page.getByTestId("targets-measure-bookings").click();
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toContainText("no bookings target yet");
    await expect(page.getByTestId(`targets-yearcell-${t.bea.key}`)).toHaveAttribute("title", note);
    await expect(cell(page, t.bea, t.month)).toHaveAttribute("title", new RegExp(`No bookings target yet: no bookings in the last 12 months`));
    await editRow(page, t.bea.key);
    await expect(page.getByTestId("targets-bookings-info")).toHaveText(note);
  });

  test("saving a shop figure shares it equally between the people who sell in it: live preview first, automatic rows, the shop months follow, history says how many", async ({ page }) => {
    const t = await world(page);
    const shopApi = (await gridApi(page, t.year)).rows.find((r) => r.key === t.shop1.key);
    const sellers = shopApi?.sellers ?? [];
    expect(sellers.length, "shop 1 has at least one seller").toBeGreaterThanOrEqual(1);
    expect(sellers.map((s) => s.userId)).toContain(t.w.agent.id); // Ann sells
    const n = sellers.length;
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", String(n * 1200));
    // The preview lists each seller before anything is saved.
    for (const s of sellers) await expect(page.getByTestId(`targets-preview-${s.userId}`), s.name).toHaveText(`${s.name} £1,200`);
    await expect(page.getByTestId("targets-preview-refusal")).toHaveCount(0);
    const untouched = await queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where branch_id = $1 and year = $2 and source = 'auto'`, [t.shop1.branchId, t.year]);
    expect(untouched[0].n).toBe("0"); // looking changes nothing
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    for (const s of sellers) {
      const mine = await queryRows<{ total: string; sources: string }>(
        `select sum(target_amount)::text as total, string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`,
        [t.shop1.branchId, s.userId, t.year],
      );
      expect(Number(mine[0].total), s.name).toBe(1200);
      expect(mine[0].sources, s.name).toBe("auto");
    }
    const shopTotal = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from shop_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]);
    expect(Number(shopTotal[0].total)).toBe(n * 1200);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`${t.shop1Name}: ${t.year} profit target set to ${gbp(n * 1200)}, shared between ${n} ${n === 1 ? "person" : "people"}`);
  });

  test("a figure set by hand on an agent is kept when the shop is saved, marks the agent, moves the shop total, and Back to automatic clears the mark", async ({ page }) => {
    const t = await world(page);
    const sellers = (await gridApi(page, t.year)).rows.find((r) => r.key === t.shop1.key)?.sellers ?? [];
    const n = sellers.length;
    const total = async () => Number((await queryRows<{ total: string }>(`select sum(target_amount)::text as total from shop_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]))[0].total);
    await openTargets(page);
    // 1. Ann's own figure changed from the grid: set by hand, and the shop total is now the sum of its sellers.
    await editRow(page, t.ann.key);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", "6600");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-handset-marker")).toBeVisible();
    await expect(row(page, t.ann).getByRole("rowheader")).toContainText("set by hand");
    const manual = await queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 and source = 'manual'`, [t.shop1.branchId, t.w.agent.id, t.year]);
    expect(manual[0].n).toBe("12");
    // The shop total is the sum of EVERY agent row of the shop (sellers and anyone still holding a target).
    const agentSum = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from agent_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]);
    expect(await total()).toBe(Number(agentSum[0].total));
    // 2. A shop save keeps Ann's figure; the preview says so.
    await editRow(page, t.shop1.key);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", "60000");
    await expect(page.getByTestId(`targets-preview-${t.w.agent.id}`)).toContainText("£6,600 (set by hand, kept)");
    if (n === 1) {
      // Everyone is set by hand, so the shop figure must equal their sum: the preview refuses and Save is off.
      await expect(page.getByTestId("targets-preview-refusal")).toContainText("everyone who sells in this shop is set by hand");
      await expect(page.getByTestId("targets-save")).toBeDisabled();
    } else {
      await expect(page.getByTestId("targets-preview-refusal")).toHaveCount(0);
      await page.getByTestId("targets-save").click();
      await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
      const ann = await queryRows<{ total: string; sources: string }>(`select sum(target_amount)::text as total, string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.shop1.branchId, t.w.agent.id, t.year]);
      expect(Number(ann[0].total)).toBe(6600);
      expect(ann[0].sources).toBe("manual");
      expect(await total()).toBe(60000);
    }
    // 3. A shop figure below what is set by hand is refused on screen (Save disabled) and nothing is written.
    await editRow(page, t.shop1.key);
    await page.getByTestId("targets-split-even").click();
    await typeInto(page, "targets-annual", "1200");
    await expect(page.getByTestId("targets-preview-refusal")).toContainText("add up to");
    await expect(page.getByTestId("targets-save")).toBeDisabled();
    const before = await total();
    expect(before === 1200).toBe(false);
    // 4. Back to automatic (with a confirm): the mark goes, the figures stay.
    const totalBeforeAuto = await total();
    await editRow(page, t.ann.key);
    await page.getByTestId("targets-auto").click();
    await expect(page.getByTestId("targets-auto-dialog")).toContainText("Their figure will be re-shared equally with the rest of the shop");
    await page.getByTestId("targets-auto-cancel").click();
    await expect(page.getByTestId("targets-handset-marker")).toBeVisible();
    await page.getByTestId("targets-auto").click();
    await page.getByTestId("targets-auto-confirm").click();
    await expect(page.getByTestId("targets-saved")).toContainText("Back to automatic");
    await expect(page.getByTestId("targets-handset-marker")).toHaveCount(0);
    await expect(page.getByTestId("targets-auto")).toHaveCount(0);
    // The figure is re-shared at once (the old hand-set number does not linger) and the shop total does not move.
    const after = await queryRows<{ sources: string }>(`select string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.shop1.branchId, t.w.agent.id, t.year]);
    expect(after[0].sources).toBe("auto");
    expect(await total()).toBe(totalBeforeAuto);
    await expect(page.getByTestId("targets-saved")).toContainText("Back to automatic");
  });

  test("a shop with nobody who sells is refused with a plain message and nothing is written", async ({ page }) => {
    const t = await world(page);
    await queryRows(`update branch_members set is_active = false where branch_id = $1`, [t.shop2.branchId]);
    const res = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "shop", branchId: t.shop2.branchId, months: flat(100), stretchPercent: 10 } });
    expect(res.status()).toBe(400);
    expect(await res.text()).toContain("Add someone who sells to this shop before setting its target.");
    const shop = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from shop_target_table where branch_id = $1 and year = $2`, [t.shop2.branchId, t.year]);
    expect(Number(shop[0].total)).toBe(6000);
    // The editor says the same, with Save off.
    await openTargets(page);
    await editRow(page, t.shop2.key);
    await expect(page.getByTestId("targets-preview-refusal")).toHaveText("Add someone who sells to this shop before setting its target.");
    await expect(page.getByTestId("targets-save")).toBeDisabled();
  });

  test("a shop target that differs from its agents' total (data from before the rule) is shown as it is and listed in Needs attention", async ({ page }) => {
    const t = await world(page);
    const grid = await gridApi(page, t.year);
    const shopApi = grid.rows.find((r) => r.key === t.shop1.key);
    expect(shopApi?.profit.target).toEqual(flat(1000)); // nothing was changed on read
    const ids = new Set((shopApi?.sellers ?? []).map((s) => s.userId));
    const agentsTotal = grid.rows.filter((r) => r.kind === "agent" && r.key.startsWith(`agent:${t.shop1.branchId}:`) && ids.has(r.key.split(":")[2])).reduce((s, r) => s + sum(r.profit.target ?? []), 0);
    expect(agentsTotal).not.toBe(12000);
    await openTargets(page);
    const item = page.locator('[data-testid="targets-attention-item"][data-kind="mismatch"]').filter({ hasText: t.shop1Name });
    if ((await item.count()) > 0) {
      await expect(item.first()).toContainText(`${t.shop1Name}: target £12,000 differs from its agents' total ${gbp(agentsTotal)}.`);
      await expect(item.first()).toContainText("Open the shop and save to share it out.");
    } else {
      // The list holds six items at most: behind-pace items come first and can fill it.
      await expect(page.locator('[data-testid="targets-attention-item"]')).toHaveCount(6);
    }
  });

  test("saving all zeros turns the row back to 'not set' and leaves no stored amount", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await expect(page.getByTestId(`targets-yearcell-${t.sam.key}`)).toContainText("% of £600");
    await editRow(page, t.sam.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("600");
    await typeInto(page, "targets-annual", "");
    await expectEditorMonths(page, flat(0));
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £0. Stretch target: £0.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId(`targets-yearcell-${t.sam.key}`)).toContainText("no target");
    await expect(cell(page, t.sam, t.month)).toHaveAttribute("title", `${MONTH_SHORT[t.month - 1]}: ${gbp(t.sam.profit[t.month - 1])}, no target set`);
    const left = await queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where user_id = $1 and year = $2 and target_amount > 0`, [t.w.agent2.id, t.year]);
    expect(left[0].n).toBe("0");
    const api = (await gridApi(page, t.year)).rows.find((r) => r.key === t.sam.key);
    expect(api?.profit.target).toBeNull();
    // She no longer counts as having a target in the headline figure, and neither does her shop: a shop's target is the sum of its
    // sellers' and Sam is the only seller in shop 2.
    const withTarget = [t.shop1, t.ann, t.hana];
    const onPace = withTarget.filter((r) => ytd(r.profit, t.month) >= paceOf(r.profitTarget, t)).length;
    await expect(page.getByTestId("targets-kpi-on-pace-value")).toHaveText(`${onPace} of 3`);
  });

  test("an invalid save is refused by the server and nothing is written (negative month)", async ({ page }) => {
    const t = await world(page);
    const bad = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "agent", branchId: t.ann.branchId, userId: t.w.agent.id, months: [...flat(1).slice(0, 11), -5], stretchPercent: 10 } });
    expect(bad.status()).toBe(400);
    const wrongKind = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "shop", branchId: t.shop1.branchId, userId: t.w.agent.id, months: flat(1), stretchPercent: 10 } });
    expect(wrongKind.status()).toBe(400);
    const sum2 = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.ann.branchId, t.w.agent.id, t.year]);
    expect(Number(sum2[0].total)).toBe(6000);
  });
});

/* ======================================================================================= */

test.describe("homeworkers", () => {
  test("a homeworker's profit target has a note box and shows their own figure; shops, agents and the Bookings type have neither; a bad note is refused by the API", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    for (const r of [t.ann, t.shop1]) {
      await editRow(page, r.key);
      await expect(page.getByTestId("targets-note"), r.name).toHaveCount(0);
      await expect(page.getByTestId("targets-own-figure"), r.name).toHaveCount(0);
      await expect(page.getByTestId("targets-undo"), r.name).toHaveCount(0);
    }
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-note")).toBeVisible();
    await expect(page.getByLabel("Note (why this was changed)")).toHaveValue("");
    await expect(page.getByTestId("targets-own-figure")).toHaveText("Their own target: £4,800");
    await expect(page.getByTestId("targets-undo"), "no override yet, nothing to undo").toHaveCount(0);
    await expect(page.getByTestId("targets-type-bookings")).toHaveCount(0); // there is no Bookings type to switch to

    // The API is strict: a note is for a homeworker's profit target only, and at most 500 characters.
    const send = async (over: Record<string, unknown>) =>
      page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "homeworker", branchId: t.hana.branchId, userId: t.w.homeworker.id, months: flat(500), stretchPercent: 10, ...over } });
    expect((await send({ kind: "agent", branchId: t.ann.branchId, userId: t.w.agent.id, note: "x" })).status()).toBe(400);
    expect((await send({ kind: "shop", branchId: t.shop1.branchId, userId: undefined, note: "x" })).status()).toBe(400);
    expect((await send({ metric: "bookings", note: "x" })).status()).toBe(400);
    expect((await send({ note: "x".repeat(501) })).status()).toBe(400);
    const unchanged = await queryRows<{ sources: string }>(`select string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(unchanged[0].sources).toBe("self");
  });

  test("an override saved with a note keeps it on every changed month and shows it again when the row is reopened; saving again without touching it keeps it; clearing it removes it", async ({ page }) => {
    const t = await world(page);
    const note = "Raised after the March review";
    const noted = async () => queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 and note = $4`, [t.hana.branchId, t.w.homeworker.id, t.year, note]);
    await openTargets(page);
    await editRow(page, t.hana.key);
    await page.getByTestId("targets-split-even").click(); // 550 every month, so every month differs from her own 400 and takes the note
    await typeInto(page, "targets-annual", "6600");
    await typeInto(page, "targets-note", note);
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    expect((await noted())[0].n).toBe("12");
    const api = (await gridApi(page, t.year)).rows.find((r) => r.key === t.hana.key);
    expect(api?.profit.override).toEqual({ isOverridden: true, selfTotal: 4800, selfMonths: flat(400), note });
    await expect(page.getByTestId("targets-undo")).toBeVisible();

    // Reopen from scratch: the note is back, with their own figure and the undo button.
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-note")).toHaveValue(note);
    await expect(page.getByTestId("targets-own-figure")).toHaveText("Their own target: £4,800");
    await expect(page.getByTestId("targets-undo")).toBeVisible();

    // Save again without touching the note: it stays.
    await typeInto(page, "targets-annual", "7200");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    expect((await noted())[0].n).toBe("12");

    // Clear it and save: no month keeps a note.
    await typeInto(page, "targets-note", "");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    const left = await queryRows<{ n: string }>(`select count(*)::text as n from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 and note is not null`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(left[0].n).toBe("0");
  });

  test("a note-only save (no figure changed) is stored as an override carrying the note, shows on reopen, and Undo then removes it", async ({ page }) => {
    const t = await world(page);
    const note = "Confirmed her 4,800 with Hazel";
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("4800");
    await typeInto(page, "targets-note", note);
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    const rows = await queryRows<{ n: string; total: string; sources: string }>(
      `select count(*)::text as n, sum(target_amount)::text as total, string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 and note = $4`,
      [t.hana.branchId, t.w.homeworker.id, t.year, note],
    );
    expect(rows[0].n).toBe("12");
    expect(Number(rows[0].total)).toBe(4800);
    expect(rows[0].sources).toBe("admin");
    // Reopen: the note is there and Undo is offered even though the figures equal her own.
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-note")).toHaveValue(note);
    await expect(page.getByTestId("targets-undo")).toBeVisible();
    await page.getByTestId("targets-undo").click();
    await page.getByTestId("targets-undo-confirm").click();
    await expect(page.getByTestId("targets-saved")).toHaveText("Put back to their own figure.");
    await expect(page.getByTestId("targets-note")).toHaveValue("");
    const after = await queryRows<{ sources: string; notes: string }>(`select string_agg(distinct source, ',') as sources, count(note)::text as notes from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(after[0]).toEqual({ sources: "self", notes: "0" });
  });

  test("editing one note leaves a different note on an unchanged month alone", async ({ page }) => {
    const t = await world(page);
    // January carries an older note, every other month a newer one (set by two override calls).
    let res = await page.request.put(`/api/v2/targets/homeworkers/${t.w.homeworker.id}/override`, { data: { year: t.year, months: flat(500), note: "Older note A" } });
    expect(res.status(), await res.text()).toBe(200);
    await queryRows(`update agent_target_table set updated_at = now() - interval '30 days' where branch_id = $1 and user_id = $2 and year = $3 and month = 1`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    await queryRows(`update agent_target_table set note = 'Newer note B' where branch_id = $1 and user_id = $2 and year = $3 and month > 1`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-note")).toHaveValue("Newer note B"); // the most recent one is shown
    await typeInto(page, "targets-note", "Edited note B");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    const notes = await queryRows<{ month: number; note: string }>(`select month, note from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 order by month`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(notes[0].note).toBe("Older note A");
    for (const n of notes.slice(1)) expect(n.note, `month ${n.month}`).toBe("Edited note B");
  });

  test("Undo to their own figure asks first, then puts every month back to their own figure, reloads the row and shows in Change history", async ({ page }) => {
    const t = await world(page);
    const note = "Agreed in the January review";
    const res = await page.request.put(`/api/v2/targets/homeworkers/${t.w.homeworker.id}/override`, { data: { year: t.year, months: flat(500), note } });
    expect(res.status(), await res.text()).toBe(200);
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("6000");
    await expect(page.getByTestId("targets-note")).toHaveValue(note);

    // Cancel changes nothing.
    await page.getByTestId("targets-undo").click();
    await expect(page.getByTestId("targets-undo-dialog")).toBeVisible();
    await page.getByTestId("targets-undo-cancel").click();
    await expect(page.getByTestId("targets-undo-dialog")).toHaveCount(0);
    const still = await queryRows<{ sources: string }>(`select string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(still[0].sources).toBe("admin");

    // Confirm: back to her own 4,800.
    await page.getByTestId("targets-undo").click();
    await page.getByTestId("targets-undo-confirm").click();
    await expect(page.getByTestId("targets-saved")).toHaveText("Put back to their own figure.");
    await expect(page.getByTestId("targets-annual")).toHaveValue("4800");
    await expect(page.getByTestId("targets-note")).toHaveValue("");
    await expect(page.getByTestId("targets-undo")).toHaveCount(0);
    await expect(page.getByTestId(`targets-yearcell-${t.hana.key}`)).toContainText(`% of ${short(4800)}`);
    const rows = await queryRows<{ target: string; sources: string; notes: string }>(
      `select sum(target_amount)::text as target, string_agg(distinct source, ',') as sources, count(note)::text as notes from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`,
      [t.hana.branchId, t.w.homeworker.id, t.year],
    );
    expect(Number(rows[0].target)).toBe(4800);
    expect(rows[0].sources).toBe("self");
    expect(rows[0].notes).toBe("0");
    const api = (await gridApi(page, t.year)).rows.find((r) => r.key === t.hana.key);
    expect(api?.profit.override).toMatchObject({ isOverridden: false, selfTotal: 4800, note: null });
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Hana Homeworker: ${t.year} profit target put back to their own figure`);

    // She sees her own target again and no "your admin changed it" note.
    await signIn(page, t.w.homeworker.email);
    await page.goto("/my-targets");
    await expect(page.getByTestId("override-note")).toHaveCount(0);
  });

  test("with no own figure to go back to, Undo is not offered and no own figure is stated", async ({ page }) => {
    const t = await world(page);
    await queryRows(`delete from agent_target_table where branch_id = $1 and user_id = $2`, [t.hana.branchId, t.w.homeworker.id]);
    const res = await page.request.put(`/api/v2/targets/homeworkers/${t.w.homeworker.id}/override`, { data: { year: t.year, months: flat(100), note: "Set by the office" } });
    expect(res.status(), await res.text()).toBe(200);
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-note")).toHaveValue("Set by the office");
    await expect(page.getByTestId("targets-own-figure")).toHaveCount(0);
    await expect(page.getByTestId("targets-undo")).toHaveCount(0);
  });

  test("the bonus panel shows for a homeworker only; the bonus and stretch percentages persist after a reload; a bad bonus is refused on screen", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    for (const r of [t.ann, t.shop1]) {
      await editRow(page, r.key);
      await expect(page.getByTestId("targets-bonus"), r.name).toHaveCount(0);
    }
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-bonus")).toBeVisible();
    await expect(page.getByTestId("targets-editor-type-badge")).toHaveText("Homeworker");
    await expect(page.getByTestId("targets-bonus-target")).toHaveValue("");
    await expect(page.getByTestId("targets-bonus-stretch")).toHaveValue("");

    await typeInto(page, "targets-bonus-target", "abc");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-save-error")).toHaveText("Bonus must be a number from 0 to 100, with up to two decimals.");
    await expect(page.getByTestId("targets-saved")).toHaveText("");
    const none = await queryRows<{ n: string }>(`select count(*)::text as n from homeworker_bonus_setting_table where branch_id = $1`, [t.hana.branchId]);
    expect(none[0].n).toBe("0");

    await typeInto(page, "targets-bonus-target", "5");
    await typeInto(page, "targets-bonus-stretch", "7.5");
    await typeInto(page, "targets-stretch", "20");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-save-error")).toHaveCount(0);

    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-bonus-target")).toHaveValue("5");
    await expect(page.getByTestId("targets-bonus-stretch")).toHaveValue("7.5");
    await expect(page.getByTestId("targets-stretch")).toHaveValue("20");
    const api = (await gridApi(page, t.year)).rows.find((r) => r.key === t.hana.key);
    expect(api?.bonus).toEqual({ atTarget: 5, atStretch: 7.5 });
    expect(api?.profit.stretchPercent).toBe(20);
    // A bonus is not a target: a blank bonus box saves as "not set" again.
    await typeInto(page, "targets-bonus-target", "");
    await typeInto(page, "targets-bonus-stretch", "");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    const cleared = (await gridApi(page, t.year)).rows.find((r) => r.key === t.hana.key);
    expect(cleared?.bonus).toEqual({ atTarget: null, atStretch: null });
  });

  test("an admin's profit target for a homeworker is an override: it replaces the effective target and keeps the owner's own figure, which /my-targets still shows", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("4800");
    await typeInto(page, "targets-annual", "6600");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId(`targets-yearcell-${t.hana.key}`)).toContainText(`% of ${short(6600)}`);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Hana Homeworker: ${t.year} profit target set to £6,600`);

    const rows = await queryRows<{ target: string; self: string; sources: string }>(
      `select sum(target_amount)::text as target, sum(self_amount)::text as self, string_agg(distinct source, ',') as sources from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`,
      [t.hana.branchId, t.w.homeworker.id, t.year],
    );
    expect(Number(rows[0].target)).toBe(6600);
    expect(Number(rows[0].self)).toBe(4800); // her own figure is kept
    expect(rows[0].sources).toBe("admin");

    // What she sees: the year view says her own target is 4,800 and the effective one 6,000, set by an admin.
    await signIn(page, t.w.homeworker.email);
    const year = await dataOf<{ homeworkers: { months: number[]; selfMonths: (number | null)[]; source: string }[] }>(await page.request.get(`/api/v2/targets/year?year=${t.year}`));
    expect(year.homeworkers).toHaveLength(1);
    expect(sum(year.homeworkers[0].months)).toBe(6600);
    expect(sum(year.homeworkers[0].selfMonths.map((x) => x ?? 0))).toBe(4800);
    expect(year.homeworkers[0].source).toBe("admin");
    await page.goto("/my-targets");
    await expect(page.getByTestId("override-note")).toContainText("Your admin set your target to £6,600");
    await expect(page.getByTestId("override-note")).toContainText("It replaces your own £4,800");
  });
});

/* ======================================================================================= */

test.describe("fix round: pasted amounts, deep-link views, kept override notes, inactive shop", () => {
  test("filling '£40,000.00' into the Year target gives 40,000 (not 4,000,000), splits to that total and saves as such", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.bea.key);
    await page.getByTestId("targets-annual").fill("£40,000.00");
    await expect(page.getByTestId("targets-annual")).toHaveValue("40000");
    expect(sum(await editorMonths(page))).toBe(40000);
    await expect(page.getByTestId("targets-check")).toContainText("Months add up to £40,000.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`Bea Agentb: ${t.year} profit target set to £40,000`);
    const stored = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.bea.branchId, t.w.agentB.id, t.year]);
    expect(Number(stored[0].total)).toBe(40000);
  });

  test("/agency/targets/agents, /shops and /homeworkers start the grid on that View; /allocate and the plain path start on Company", async ({ page }) => {
    await world(page);
    const groups = ["shop", "agent", "homeworker"] as const;
    for (const [path, view] of [
      ["/agency/targets/agents", "agent"],
      ["/agency/targets/shops", "shop"],
      ["/agency/targets/homeworkers", "homeworker"],
      ["/agency/targets/allocate", "all"],
      ["/agency/targets", "all"],
    ] as const) {
      await openTargets(page, path);
      await expect(page.getByTestId(`targets-view-${view}`), path).toHaveAttribute("aria-pressed", "true");
      for (const g of groups) await expect(page.getByTestId(`targets-group-${g}`), `${path} group ${g}`).toHaveCount(view === "all" || view === g ? 1 : 0);
    }
  });

  test("a homeworker month overridden with a note keeps its note when the admin re-saves that homeworker's profit target from the grid", async ({ page }) => {
    const t = await world(page);
    const note = "Agreed in the January review";
    const res = await page.request.put(`/api/v2/targets/homeworkers/${t.w.homeworker.id}/override`, { data: { year: t.year, months: flat(500), note } });
    expect(res.status(), await res.text()).toBe(200);
    const noted = async () => queryRows<{ n: string; total: string }>(
      `select count(*)::text as n, coalesce(sum(target_amount),0)::text as total from agent_target_table where branch_id = $1 and user_id = $2 and year = $3 and note = $4`,
      [t.hana.branchId, t.w.homeworker.id, t.year, note],
    );
    expect((await noted())[0].n).toBe("12");
    await openTargets(page);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("6000");
    await typeInto(page, "targets-annual", "6600");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    const after = await noted();
    expect(after[0].n, "every month keeps its override note").toBe("12");
    expect(Number(after[0].total)).toBe(6600);
    // The homeworker still sees the note, and their own figure is kept.
    await signIn(page, t.w.homeworker.email);
    const year = await dataOf<{ homeworkers: { note: string | null; source: string; months: number[] }[] }>(await page.request.get(`/api/v2/targets/year?year=${t.year}`));
    expect(year.homeworkers[0].note).toBe(note);
    expect(year.homeworkers[0].source).toBe("admin");
    expect(sum(year.homeworkers[0].months)).toBe(6600);
  });

  test("a save for an inactive shop is refused with 404 and writes nothing", async ({ page }) => {
    const t = await world(page);
    await queryRows(`update branches set is_active = false where id = $1`, [t.shop2.branchId]);
    const counts = async () => queryRows<{ a: string; b: string }>(
      `select (select coalesce(sum(target_amount),0)::text from shop_target_table where branch_id = $1) as a,
              (select count(*)::text from target_row_setting_table where branch_id = $1) as b`,
      [t.shop2.branchId],
    );
    const before = await counts();
    // Profit: the shop is not there to set (404). Bookings: refused before that, because it cannot be saved at all (400).
    for (const [metric, status] of [["profit", 404], ["bookings", 400]] as const) {
      const res = await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric, kind: "shop", branchId: t.shop2.branchId, months: flat(7), stretchPercent: 15 } });
      expect(res.status(), `${metric}: ${await res.text()}`).toBe(status);
    }
    expect(await counts()).toEqual(before);
    expect(Number(before[0].a)).toBe(6000);
  });
});

test.describe("Needs attention and Against pace", () => {
  const shared = sharedWorld(seedTargetsWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("Needs attention lists every person and shop behind pace, with the figures, then next year's 'not set' rows", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    const behind = [t.shop2, t.shop1, t.sam, t.ann, t.hana]
      .map((r) => ({ r, done: ytd(r.profit, t.month), pace: paceOf(r.profitTarget, t) }))
      .filter((x) => x.done / x.pace < 0.95);
    const items = page.getByTestId("targets-attention-item");
    const total = await items.count();
    expect(total).toBeLessThanOrEqual(6);
    for (const x of behind.slice(0, 6)) {
      const item = page.locator('[data-testid="targets-attention-item"][data-kind="behind"]').filter({ hasText: x.r.name });
      await expect(item, x.r.name).toHaveCount(1);
      await expect(item).toContainText(`${x.r.name} is ${Math.round((1 - x.done / x.pace) * 100)}% behind pace`);
      await expect(item).toContainText(`Profit ${gbp(x.done)} so far against ${gbp(x.pace)} expected by today.`);
    }
    await expect(page.locator('[data-testid="targets-attention-item"][data-kind="behind"]')).toHaveCount(Math.min(6, behind.length));
    // Bea has no target, so she is never "behind".
    await expect(page.locator('[data-testid="targets-attention-item"]').filter({ hasText: "Bea Agentb is" })).toHaveCount(0);
    // Behind-pace items come first. Any room left goes to next year's rows with a target still to set (shops come first).
    const kinds = await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
    expect(kinds).toEqual([...kinds].sort((a, b) => (a === b ? 0 : a === "behind" ? -1 : 1)));
    // Shops whose stored target differs from their agents' total sit between them (the list holds six at most).
    const mismatches = await page.locator('[data-testid="targets-attention-item"][data-kind="mismatch"]').count();
    if (behind.length + mismatches < 6) {
      const unset = page.locator('[data-testid="targets-attention-item"][data-kind="unset"]');
      await expect(unset.first()).toContainText(`${t.shop2Name}: ${t.year + 1} profit target not set`);
      await expect(unset.first()).toContainText("Set these before 1 January so the month view starts tracking.");
      await expect(unset).toHaveCount(6 - behind.length - mismatches);
    }
  });

  test("Against pace ranks agents and homeworkers by profit against pace, highest first, and leaves out shops and rows with no target", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    // Sam (target 50 a month) > Ann (500) > Hana (400), on any day of the year.
    const ranked = [t.sam, t.ann, t.hana].map((r) => ({ r, ratio: ytd(r.profit, t.month) / paceOf(r.profitTarget, t) })).sort((a, b) => b.ratio - a.ratio);
    expect(ranked.map((x) => x.r.name)).toEqual(["Sam Secondshop", "Ann Agent", "Hana Homeworker"]);
    const rows = page.getByTestId("targets-pace-row");
    await expect(rows).toHaveCount(3);
    expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-key")))).toEqual(ranked.map((x) => x.r.key));
    for (const [i, x] of ranked.entries()) await expect(rows.nth(i).getByTestId("targets-pace-pct")).toHaveText(`${Math.round(x.ratio * 100)}%`);
    await expect(page.getByTestId("targets-pace")).toContainText(`Against pace, ${t.year}`);
    for (const r of [t.shop1, t.shop2, t.bea]) await expect(page.locator(`[data-testid="targets-pace-row"][data-key="${r.key}"]`)).toHaveCount(0);
  });
});

/* ======================================================================================= */

test.describe("an agency with no targets (own world: it deletes)", () => {
  test("an agency with no targets says so in both cards", async ({ page }) => {
    const t = await world(page);
    await queryRows(`delete from shop_target_table where branch_id = any($1::uuid[])`, [[t.shop1.branchId, t.shop2.branchId]]);
    await queryRows(`delete from agent_target_table where branch_id = any($1::uuid[])`, [[t.shop1.branchId, t.shop2.branchId, t.hana.branchId]]);
    await openTargets(page);
    await expect(page.getByTestId("targets-pace-empty")).toHaveText("No profit targets set yet.");
    await expect(page.locator('[data-testid="targets-attention-item"][data-kind="behind"]')).toHaveCount(0);
    await expect(page.getByTestId("targets-kpi-target-value")).toHaveText("£0");
    await expect(page.getByTestId("targets-kpi-pace-value")).toHaveText("—");
    await expect(page.getByTestId("targets-kpi-achieved-sub")).toHaveText("No year target set");
  });
});
test.describe("what the other pages read", () => {
  test("after a grid save the admin dashboard month target and Forwards both read the shop target that was changed", async ({ page }) => {
    const t = await world(page);
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await typeInto(page, `targets-month-${t.month}`, "2500");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    // This month's company target = shop 1 (now 2,500) + shop 2 (500) + the homeworker's own 400.
    await page.goto("/agency/overview");
    await expect(page.getByTestId("section-profit-target")).toBeVisible();
    await expect(page.getByTestId("target-ring")).toContainText(`of ${gbp(3400)}`);
    const overview = await dataOf<{ months: { month: string; target: number | null; breakEven: number | null }[] }>(await page.request.get("/api/v2/forwards/overview"));
    const key = `${t.year}-${String(t.month).padStart(2, "0")}`;
    expect(overview.months[0].month).toBe(key);
    expect(overview.months[0].target).toBe(3400);
    // No break-even was set in this world: the break-even field is its own figure and is null, never the target.
    expect(overview.months[0].breakEven).toBeNull();
    // The old reader of the same table (the year view) agrees.
    const year = await dataOf<{ branches: { id: string; months: number[] }[] }>(await page.request.get(`/api/v2/targets/year?year=${t.year}`));
    expect(year.branches.find((b) => b.id === t.shop1.branchId)?.months[t.month - 1]).toBe(2500);
  });

  test("a branch manager still opens /branch/targets and can change an agent's target; a homeworker still opens /my-targets and saves their own", async ({ page }) => {
    const t = await world(page);
    await signIn(page, t.w.manager1.email);
    await page.goto("/branch/targets");
    await expect(page.getByTestId("section-branch-targets")).toBeVisible();
    await expect(page.getByTestId(`shop-card-${t.shop1.branchId}`)).toBeVisible();
    await expect(page.getByTestId(`shop-card-${t.shop2.branchId}`)).toHaveCount(0); // only their own shop
    const annRow = page.getByTestId(`agent-row-${t.ann.branchId}|${t.w.agent.id}`);
    await expect(annRow).toBeVisible();
    await annRow.getByRole("button", { name: "Edit target for Ann Agent" }).click();
    await expect(page.getByTestId("agent-drawer")).toBeVisible();
    await expect(page.getByTestId("agent-yearly")).toHaveValue("6,000");
    await page.getByTestId("agent-yearly").fill("6,600");
    await page.getByTestId("button-save-agent").click();
    // The server keeps the long-standing rule: a manager only divides the shop's target between their agents. Ann alone
    // cannot go up while the shop target stays put, so the save is refused with the month and both totals.
    await expect(page.getByText(/your agents' targets add up to/).first()).toBeVisible();
    await expect(page.getByText(/but the shop target is/).first()).toBeVisible();
    const ann = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.ann.branchId, t.w.agent.id, t.year]);
    expect(Number(ann[0].total)).toBe(6000);

    // Once the shop equals its agents (an admin save of an agent moves the shop with it), moving a pound figure between
    // two agents is accepted, both months are marked as set by hand and the shop total does not change.
    await signIn(page, t.w.admin.email);
    const annMonths = flat(500);
    expect((await page.request.put("/api/v2/targets/grid/row", { data: { year: t.year, metric: "profit", kind: "agent", branchId: t.ann.branchId, userId: t.w.agent.id, months: annMonths, stretchPercent: 10 } })).status()).toBe(200);
    const shopTotal = async () => Number((await queryRows<{ total: string }>(`select sum(target_amount)::text as total from shop_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]))[0].total);
    const before = await shopTotal();
    await signIn(page, t.w.manager1.email);
    const move = await page.request.post("/api/v2/targets/allocation", {
      data: {
        year: t.year,
        agents: [
          { branchId: t.ann.branchId, userId: t.w.agent.id, months: annMonths.map((v, i) => (i === 0 ? v - 100 : v)) },
          { branchId: t.bea.branchId, userId: t.w.agentB.id, months: flat(0).map((v, i) => (i === 0 ? 100 : v)) },
        ],
      },
    });
    expect(move.status(), await move.text()).toBe(200);
    expect(await shopTotal()).toBe(before);
    const marks = await queryRows<{ source: string }>(`select source from agent_target_table where branch_id = $1 and year = $2 and month = 1 and user_id = any($3)`, [t.ann.branchId, t.year, [t.w.agent.id, t.w.agentB.id]]);
    expect(marks.map((m) => m.source)).toEqual(["manual", "manual"]);

    await signIn(page, t.w.homeworker.email);
    await page.goto("/my-targets");
    await expect(page.getByTestId("section-my-targets")).toBeVisible();
    await expect(page.getByTestId("my-yearly")).toHaveValue("4,800");
    await page.getByTestId("my-yearly").fill("5,400");
    await page.getByTestId("button-save-my-target").click();
    await expect(page.getByText("Your target is saved").first()).toBeVisible();
    const hana = await queryRows<{ total: string; self: string }>(`select sum(target_amount)::text as total, sum(self_amount)::text as self from agent_target_table where branch_id = $1 and user_id = $2 and year = $3`, [t.hana.branchId, t.w.homeworker.id, t.year]);
    expect(Number(hana[0].total)).toBe(5400);
    expect(Number(hana[0].self)).toBe(5400);
  });
});

/* ======================================================================================= */
/* Break-even per shop per month: set in the shop's editor, shown in the grid and the history, read by Forwards (see forwards.spec.ts). */

/** A valid shop save as the page sends it: the shop's own target months and stretch, plus whatever break-even is given. */
const shopSave = (t: TargetsWorld, r: RowFacts, breakEven?: unknown) => ({
  year: t.year,
  metric: "profit",
  kind: "shop",
  branchId: r.branchId,
  months: r.profitTarget,
  stretchPercent: 10,
  ...(breakEven === undefined ? {} : { breakEven }),
});

interface ApiHistoryItem {
  action: string;
  year: number | null;
  total: number | null;
  entityName: string | null;
}

const historyApi = async (page: Page): Promise<ApiHistoryItem[]> => (await dataOf<{ items: ApiHistoryItem[] }>(await page.request.get("/api/v2/targets/history?limit=50"))).items;

/** What the seeded break-even world holds for shop 1 this year, as the table stores it. */
const shop1Stored = (): { month: number; amount: number }[] => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, amount: BE_SHOP1_MONTH }));

const BREAK_EVEN_TIP = (amount: number) => new RegExp(` · break-even £${amount.toLocaleString("en-GB")}$`);

test.describe("break-even per shop: saving (own world: it writes)", () => {
  test("typing a year break-even on a shop row splits it evenly, shows the check line, saves, and after a reload the chip, grid sub-line, month tooltip and Change history show it while the target figures and the target history stay as they were", { tag: "@smoke" }, async ({ page }) => {
    const t = await seedStretchedWorld(page);
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-break-even")).toBeVisible();
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: not set");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("No break-even set for this shop.");

    // 9,000 shared evenly is 750 in every month; the target (12,000) is 3,000 above it.
    await typeInto(page, "targets-break-even-annual", "9000");
    for (let m = 1; m <= 12; m += 1) await expect(page.getByTestId(`targets-break-even-month-${m}`), `month ${m}`).toHaveValue("750");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("Break-even adds up to £9,000. Target is £3,000 above it.");
    // The target's own boxes did not move.
    await expect(page.getByTestId("targets-annual")).toHaveValue("12000");
    await expect(page.getByTestId("targets-check")).toHaveText("Months add up to £12,000. Stretch target: £13,200.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-save-error")).toHaveCount(0);

    // Stored: twelve rows of 750 for this shop and year; nothing for the other shop.
    expect(await shopBreakEvenRows(t.shop1.branchId, t.year)).toEqual(shop1Stored());
    expect(await shopBreakEvenRows(t.shop2.branchId, t.year)).toEqual([]);

    // The API: the shop row carries it, the others do not; the shop's target figures are unchanged.
    const grid = await gridApi(page, t.year);
    const shop1 = grid.rows.find((r) => r.key === t.shop1.key);
    expect(shop1?.breakEven).toEqual(flat(750));
    expect(shop1?.profit.target).toEqual(flat(1000));
    expect(grid.rows.find((r) => r.key === t.shop2.key)?.breakEven ?? null).toBeNull();
    expect(grid.rows.find((r) => r.key === t.ann.key)?.breakEven ?? null).toBeNull();
    const shopTarget = await queryRows<{ total: string }>(`select sum(target_amount)::text as total from shop_target_table where branch_id = $1 and year = $2`, [t.shop1.branchId, t.year]);
    expect(Number(shopTarget[0].total)).toBe(12000);

    // History: one break-even entry and no "target set" entry for the shop.
    const items = await historyApi(page);
    expect(items.filter((i) => i.action === "targets.breakeven.set")).toEqual([expect.objectContaining({ year: t.year, total: 9000, entityName: t.shop1Name })]);
    expect(items.filter((i) => i.action === "targets.shop.set")).toHaveLength(0);

    // After a reload every place shows it.
    await openTargets(page);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`${t.shop1Name}: ${t.year} break-even set to £9,000`);
    await expect(page.getByTestId("targets-history-item").filter({ hasText: "profit target set" })).toHaveCount(0);
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £9.0k");
    await expect(row(page, t.shop2).getByRole("rowheader")).not.toContainText("break-even");
    await expect(cell(page, t.shop1, 2)).toHaveAttribute("title", BREAK_EVEN_TIP(750));
    await expect(cell(page, t.shop2, 2)).not.toHaveAttribute("title", /break-even/);
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: £9,000");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("9000");
    await expect(page.getByTestId("targets-break-even-month-1")).toHaveValue("750");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("Break-even adds up to £9,000. Target is £3,000 above it.");
    await expect(page.getByTestId("targets-annual")).toHaveValue("12000");
  });

  test("editing single break-even months moves the year total and the check line; setting every month back to 0 removes the break-even: chip 'not set', no stored rows, history 'removed'", async ({ page }) => {
    const t = await seedBreakEvenWorld(page);
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: £9,000");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("9000");

    // March 750 -> 5,000 adds 4,250: 13,250 against a 12,000 target.
    await typeInto(page, "targets-break-even-month-3", "5000");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("13250");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("Break-even adds up to £13,250. Target is £1,250 below it.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    expect(await shopBreakEvenRows(t.shop1.branchId, t.year)).toEqual(shop1Stored().map((r) => (r.month === 3 ? { ...r, amount: 5000 } : r)));
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`${t.shop1Name}: ${t.year} break-even set to £13,250`);
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £13.3k");
    await expect(cell(page, t.shop1, 3)).toHaveAttribute("title", BREAK_EVEN_TIP(5000));

    // Every month to 0: the same as having none.
    await editRow(page, t.shop1.key);
    for (let m = 1; m <= 12; m += 1) await typeInto(page, `targets-break-even-month-${m}`, "0");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("No break-even set for this shop.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    expect(await shopBreakEvenRows(t.shop1.branchId, t.year)).toEqual([]);
    expect((await gridApi(page, t.year)).rows.find((r) => r.key === t.shop1.key)?.breakEven ?? null).toBeNull();
    // The other shop is untouched.
    expect((await shopBreakEvenRows(t.shop2.branchId, t.year)).map((r) => r.amount)).toEqual(flat(BE_SHOP2_MONTH));

    await openTargets(page);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`${t.shop1Name}: ${t.year} break-even removed`);
    await expect(row(page, t.shop1).getByRole("rowheader")).not.toContainText("break-even");
    await expect(cell(page, t.shop1, 3)).not.toHaveAttribute("title", /break-even/);
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: not set");
    const items = await historyApi(page);
    expect(items.filter((i) => i.action === "targets.breakeven.set").map((i) => i.total)).toEqual([0, 13250]);
    expect(items.filter((i) => i.action === "targets.shop.set")).toHaveLength(0);
  });

  test("a break-even higher than the shop's target still saves: the line says the target is below it", async ({ page }) => {
    const t = await seedStretchedWorld(page);
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await typeInto(page, "targets-break-even-annual", "100000");
    // 100,000 / 12 = 8,333 a month, the remainder (4) goes to December.
    await expect(page.getByTestId("targets-break-even-month-1")).toHaveValue("8333");
    await expect(page.getByTestId("targets-break-even-month-12")).toHaveValue("8337");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("Break-even adds up to £100,000. Target is £88,000 below it.");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    await expect(page.getByTestId("targets-save-error")).toHaveCount(0);
    expect((await shopBreakEvenRows(t.shop1.branchId, t.year)).map((r) => r.amount)).toEqual([...Array<number>(11).fill(8333), 8337]);
    expect((await gridApi(page, t.year)).rows.find((r) => r.key === t.shop1.key)?.profit.target).toEqual(flat(1000));

    await openTargets(page);
    await expect(page.getByTestId("targets-history-item").first()).toContainText(`${t.shop1Name}: ${t.year} break-even set to £100,000`);
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £100.0k");
    await expect(cell(page, t.shop1, 1)).toHaveAttribute("title", BREAK_EVEN_TIP(8333));
    await expect(cell(page, t.shop1, 12)).toHaveAttribute("title", BREAK_EVEN_TIP(8337));
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: £100,000");
  });

  test("switching from one shop's editor to another does not carry the first shop's break-even figures into the second, and saving the second leaves the first's stored break-even alone", async ({ page }) => {
    const t = await seedBreakEvenWorld(page);
    await openTargets(page);
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("9000");
    // Type a different figure into shop 1 and do not save it.
    await typeInto(page, "targets-break-even-annual", "12345");
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("12345");

    // Shop 2 shows its own saved figures.
    await page.getByTestId(`targets-who-${t.shop2.key}`).click();
    await expect(page.getByTestId("targets-editor-head")).toHaveText(`${t.shop2Name} · profit · ${t.year}`);
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("3000");
    for (let m = 1; m <= 12; m += 1) await expect(page.getByTestId(`targets-break-even-month-${m}`), `shop 2 month ${m}`).toHaveValue("250");
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: £3,000");
    await expect(page.getByTestId("targets-break-even-check")).toHaveText("Break-even adds up to £3,000. Target is £3,000 above it."); // shop 2's target is 500 a month: 6,000

    // Going back to shop 1 shows its saved figure, not what was typed and left.
    await page.getByTestId(`targets-who-${t.shop1.key}`).click();
    await expect(page.getByTestId("targets-break-even-annual")).toHaveValue("9000");
    await expect(page.getByTestId("targets-break-even-month-1")).toHaveValue("750");

    // Save shop 2 with a new figure.
    await page.getByTestId(`targets-who-${t.shop2.key}`).click();
    await typeInto(page, "targets-break-even-annual", "6000");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);
    expect((await shopBreakEvenRows(t.shop2.branchId, t.year)).map((r) => r.amount)).toEqual(flat(500));
    // Shop 1 still has exactly what it had: the 12,345 that was typed never reached the database.
    expect(await shopBreakEvenRows(t.shop1.branchId, t.year)).toEqual(shop1Stored());
    const items = (await historyApi(page)).filter((i) => i.action === "targets.breakeven.set");
    expect(items).toEqual([expect.objectContaining({ entityName: t.shop2Name, year: t.year, total: 6000 })]);
  });
});

test.describe("break-even per shop: who has it and who may set it (shared world: nothing here keeps a write)", () => {
  const shared = sharedWorld(seedBreakEvenWorld, async (page, t) => {
    await signIn(page, t.w.admin.email);
  });

  test("the break-even block is for a shop row only: a shop agent's editor, a homeworker's editor and the Company row have none, and the Bookings measure shows no break-even in the grid", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    // The editor opens on a shop agent to begin with.
    await expect(page.getByTestId("targets-break-even")).toHaveCount(0);
    await editRow(page, t.ann.key);
    await expect(page.getByTestId("targets-break-even")).toHaveCount(0);
    await expect(page.getByTestId("targets-break-even-annual")).toHaveCount(0);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveCount(0);
    await editRow(page, t.hana.key);
    await expect(page.getByTestId("targets-break-even")).toHaveCount(0);
    await expect(page.getByTestId("targets-bonus")).toBeVisible(); // it is the homeworker's editor
    // The Company row cannot be edited at all.
    await expect(page.getByTestId("targets-edit-company")).toHaveCount(0);
    await expect(page.getByTestId("targets-who-company")).toHaveCount(0);
    // Agents and the homeworker carry no break-even in the grid.
    for (const r of [t.ann, t.bea, t.sam, t.hana]) await expect(row(page, r).getByRole("rowheader"), r.name).not.toContainText("break-even");
    // A shop has it.
    await editRow(page, t.shop1.key);
    await expect(page.getByTestId("targets-break-even")).toBeVisible();
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £9.0k");

    // Bookings measure: the grid leaves break-even out (it is a profit figure): sub-lines and tooltips.
    await page.getByTestId("targets-measure-bookings").click();
    await expect(page.getByTestId("targets-measure-bookings")).toHaveAttribute("aria-pressed", "true");
    for (const r of [t.shop1, t.shop2]) {
      await expect(row(page, r).getByRole("rowheader"), r.name).not.toContainText("break-even");
      await expect(cell(page, r, 3), r.name).not.toHaveAttribute("title", /break-even/);
    }
    await expect(page.getByTestId("targets-row-company").getByRole("rowheader")).not.toContainText("break-even");
    await page.getByTestId("targets-measure-profit").click();
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £9.0k");
  });

  test("the Company row's break-even is the two shops added together: sub-line and month tooltip", async ({ page }) => {
    const t = await shared.use(page);
    await openTargets(page);
    // 9,000 + 3,000 a year; 750 + 250 a month.
    await expect(row(page, t.shop1).getByRole("rowheader")).toContainText("· break-even £9.0k");
    await expect(row(page, t.shop2).getByRole("rowheader")).toContainText("· break-even £3.0k");
    await expect(page.getByTestId("targets-row-company").getByRole("rowheader")).toContainText("Shops plus homeworkers · shops' break-even £12.0k");
    for (const m of [1, 6, 12]) await expect(page.getByTestId(`targets-cell-company-${m}`), `month ${m}`).toHaveAttribute("title", new RegExp(` · shops' break-even £${(BE_SHOP1_MONTH + BE_SHOP2_MONTH).toLocaleString("en-GB")}$`));
    // The homeworker's own row adds nothing of its own.
    await expect(row(page, t.hana).getByRole("rowheader")).not.toContainText("break-even");
    await editRow(page, t.shop2.key);
    await expect(page.getByTestId("targets-shop-target-breakEven")).toHaveText("Break-even: £3,000");
  });

  test("the API refuses a break-even on an agent or a homeworker row, on 11 months, on a negative or part-pound month, and for anyone but the org admin; another agency's admin cannot write to this agency's shop; nothing is written", async ({ page }) => {
    const t = await shared.use(page);
    const put = (data: unknown) => page.request.put("/api/v2/targets/grid/row", { data });
    const unchanged = async () => {
      expect(await shopBreakEvenRows(t.shop1.branchId, t.year)).toEqual(shop1Stored());
      expect((await shopBreakEvenRows(t.shop2.branchId, t.year)).map((r) => r.amount)).toEqual(flat(BE_SHOP2_MONTH));
    };

    // Agent and homeworker rows: 400 with the plain reason.
    for (const [kind, who, userId] of [["agent", t.ann, t.w.agent.id], ["homeworker", t.hana, t.w.homeworker.id]] as const) {
      const res = await put({ year: t.year, metric: "profit", kind, branchId: who.branchId, userId, months: flat(5), stretchPercent: 10, breakEven: flat(100) });
      expect(res.status(), `${kind}: ${await res.text()}`).toBe(400);
      expect(await res.text(), kind).toContain("Break-even applies to shops only");
    }
    await unchanged();

    // A bad figure on a shop row.
    for (const [what, breakEven] of [
      ["11 months", Array<number>(11).fill(100)],
      ["13 months", Array<number>(13).fill(100)],
      ["a negative month", flat(100).map((v, i) => (i === 4 ? -1 : v))],
      ["a part-pound month", flat(100).map((v, i) => (i === 4 ? 10.5 : v))],
    ] as const) {
      const res = await put(shopSave(t, t.shop1, breakEven));
      expect(res.status(), `${what}: ${await res.text()}`).toBe(400);
    }
    await unchanged();

    // Anyone but the org admin: 403, even with a perfectly good body.
    const good = shopSave(t, t.shop1, flat(1));
    for (const [who, email] of [
      ["branch manager", t.w.manager1.email],
      ["agent", t.w.agent.email],
      ["homeworker", t.w.homeworker.email],
      ["social media manager", t.w.smm.email],
    ] as const) {
      await signIn(page, email);
      const res = await put(good);
      expect(res.status(), `${who}: ${await res.text()}`).toBe(403);
    }
    await unchanged();

    // Another agency's admin: this shop is not theirs (404), and their grid does not list it.
    await signIn(page, t.w.foreign.admin.email);
    const foreign = await put(good);
    expect(foreign.status(), await foreign.text()).toBe(404);
    expect((await gridApi(page, t.year)).rows.map((r) => r.key)).not.toContain(t.shop1.key);
    await unchanged();
    // Signed out: refused.
    await page.context().clearCookies();
    expect([401, 403]).toContain((await put(good)).status());
    await unchanged();
    await signIn(page, t.w.admin.email);
    expect((await historyApi(page)).filter((i) => i.action === "targets.breakeven.set")).toHaveLength(0);
  });
});


/* ======================================================================================= */

test.describe("an invited agent who hasn't accepted yet", () => {
  test("is listed as Pending, can be given a target, and keeps it after accepting", async ({ page, request }) => {
    const agency = await seedAgency();
    await expectLoginOk(page.request, agency.adminEmail);
    const email = uniqueEmail("pending");
    const sent = await inviteViaApi(page.request, { email, orgRole: "agent", branchId: agency.branchId });
    expect(sent.status, sent.raw).toBe(201);
    const key = `agent:${agency.branchId}:${sent.data?.userId}`;

    await openTargets(page);
    await expect(page.getByTestId(`targets-row-${key}`)).toContainText(email);
    await expect(page.getByTestId(`targets-pending-${key}`)).toHaveText("Pending");

    await editRow(page, key);
    await expect(page.getByTestId("targets-editor-pending")).toBeVisible();
    await typeInto(page, "targets-annual", "12000");
    await page.getByTestId("targets-save").click();
    await expect(page.getByTestId("targets-saved")).toHaveText(SAVED_TEXT);

    // Accepted from a separate request context, so the admin stays signed in.
    expect(await acceptInviteViaApi(request, email)).toBe(200);
    await openTargets(page);
    await expect(page.getByTestId(`targets-row-${key}`)).toContainText("Ivy Invited");
    await expect(page.getByTestId(`targets-pending-${key}`)).toHaveCount(0);
    await editRow(page, key);
    await expect(page.getByTestId("targets-annual")).toHaveValue("12000");
  });
});
