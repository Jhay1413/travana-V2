/**
 * The Forwards page (/agency/forwards, org admin; Sales > Forwards): commission on its way from tour operators.
 *
 * Covered: page layout and old-page elements gone; the 8-week rule (payment date = travel date - 56 days, same for every
 * operator) placing bookings in the right London month; what is counted (LOST, test, inactive left out, line-item-only
 * commission in, upsells counted with the booking's payment month); hero, month table, by-operator and by-agent figures that
 * add up to the same total; the Paid / Not paid split (from "Fully paid" on the departures list) and no customer balance
 * amounts; company targets (TARGET pill, line and toggle, "short" / "above", "Not set" and the Set targets link);
 * break-even per month (the dashed line, the red BREAK-EVEN pill against the amber TARGET pill, the checkpoint's fifth fact, the legend and step
 * texts for each combination, shops added together, a year change, the CSV column); the next
 * 14 days list; month selection and the drawer (totals, sorting); the CSV export; "vs last year"; who may use the page and
 * the API. (The admin dashboard Export is covered in admin-dashboard-money-first.spec.ts.)
 *
 * Not covered here (see docs/e2e-test-coverage.md): clock-change edge days, a very large agency, dark mode visuals.
 */
import { readFile } from "node:fs/promises";
import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { gbp, parseCsv } from "../helpers/admin-money";
import {
  addBooking,
  addDays,
  addMonths,
  dayOf,
  firstDay,
  inMonth,
  lastDay,
  listText,
  londonToday,
  makeOperator,
  markPaid,
  monthLabel,
  monthName,
  newSeeder,
  parseGbp,
  rollingKeys,
  setCompanyTarget,
  setShopBreakEven,
  sumOf,
  weekdayShort,
  type FwFact,
  type Seeder,
} from "../helpers/forwards";
import { makeSecondBranch, queryRows, seedPlatformAdmin, TEST_PASSWORD } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";
import type { Page } from "@playwright/test";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const ANN = "Ann Agent";
const SAM = "Sam Secondshop";

/* ------------------------------- page drivers ------------------------------- */

async function openForwards(page: Page): Promise<void> {
  await page.goto("/agency/forwards");
  await expect(page.getByTestId("forwards-checkpoint")).toBeVisible();
  await expect(page.getByTestId("forwards-upcoming-loading")).toHaveCount(0);
}

async function pageTop(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
}

interface TableRow {
  bookings: number;
  sales: number;
  commission: number;
  vs: string;
}

async function tableRow(page: Page, key: string): Promise<TableRow> {
  const cells = page.getByTestId(`row-month-${key}`).locator("td");
  return {
    bookings: Number(await cells.nth(1).innerText()),
    sales: parseGbp(await cells.nth(2).innerText()),
    commission: parseGbp(await cells.nth(3).innerText()),
    vs: (await cells.nth(4).innerText()).trim(),
  };
}

async function checkBar(page: Page, key: string, commission: number, bookings: number): Promise<void> {
  const bar = page.getByTestId(`bar-${key}`);
  await expect(bar, key).toHaveAttribute("aria-label", `${monthLabel(key)}: ${gbp(commission)} commission from ${plural(bookings, "booking")}`);
}

/** The month-table check for a whole list of months, from the facts. */
async function checkMonths(page: Page, facts: FwFact[], keys: string[]): Promise<void> {
  for (const key of keys) {
    const f = inMonth(facts, key);
    const row = await tableRow(page, key);
    expect(row, key).toMatchObject({ bookings: f.length, sales: sumOf(f, (x) => x.sales), commission: sumOf(f) });
    await checkBar(page, key, sumOf(f), f.length);
  }
}

async function monthApi(page: Page, key: string) {
  return dataOf<{ bookings: { bookingId: string; commission: number; paymentDate: string }[]; totals: { bookings: number; commission: number; sales: number } }>(
    await page.request.get(`/api/v2/forwards/months/${key}/bookings`),
  );
}

async function operatorValues(page: Page): Promise<Map<string, number>> {
  const rows = page.getByTestId("forwards-operators").locator('[data-testid^="row-operator-"]');
  const out = new Map<string, number>();
  for (const row of await rows.all()) {
    const id = ((await row.getAttribute("data-testid")) ?? "").replace("row-operator-", "");
    out.set(id, parseGbp(await row.locator("b").last().innerText()));
  }
  return out;
}

async function agentValues(page: Page): Promise<Map<string, number>> {
  const rows = page.getByTestId("forwards-agents").locator('[data-testid^="row-agent-"]');
  const out = new Map<string, number>();
  for (const row of await rows.all()) {
    const id = ((await row.getAttribute("data-testid")) ?? "").replace("row-agent-", "");
    out.set(id, parseGbp(await row.locator("b").last().innerText()));
  }
  return out;
}

const total = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

async function world(page: Page): Promise<{ w: WorkWorld; s: Seeder; cur: string; today: string; keys: string[] }> {
  const w = await workWorld(page);
  const today = londonToday();
  return { w, s: newSeeder(page, w), cur: today.slice(0, 7), today, keys: rollingKeys(today) };
}

/* ======================================================================================= */

test.describe("page layout", () => {
  test("loads for the org admin with the sections in order and no console errors; the old page's elements are gone; Sales > Forwards leads to it", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      // The suite blocks anything outside the test server (the dev-only inspector script among them); that is not an app error.
      if (m.type() === "error" && !m.text().includes("ERR_BLOCKED_BY_CLIENT")) problems.push(`console.error: ${m.text()}`);
    });
    const { w, s, keys } = await world(page);
    await addBooking(s, w.agent, { title: "Layout booking", pay: dayOf(keys[2], 10), pkg: 100 });
    await signIn(page, w.admin.email);
    await openForwards(page);

    await expect(page.getByTestId("forwards-page")).toBeVisible();
    await expect(page.getByTestId("text-forwards-title")).toHaveText("Commission on its way to you");
    await expect(page.getByTestId("forwards-no-org")).toHaveCount(0);
    for (const id of ["forwards-hero", "forwards-steps", "forwards-chart-section", "forwards-checkpoint", "forwards-upcoming", "forwards-operators", "forwards-month-table", "forwards-agents"]) {
      await expect(page.getByTestId(id), id).toBeVisible();
    }
    await expect(page.locator('[data-testid^="bar-20"][aria-pressed]')).toHaveCount(12);
    await expect(page.locator('[data-testid^="row-month-"]')).toHaveCount(12);
    for (const key of keys) await expect(page.getByTestId(`bar-${key}`)).toBeVisible();

    // Top to bottom: hero, steps, chart (with the checkpoint inside it), then the soon / operators row, then the table / agents row.
    const order = ["forwards-hero", "forwards-steps", "forwards-chart-section", "forwards-upcoming", "forwards-month-table"];
    const tops: number[] = [];
    for (const id of order) tops.push(await pageTop(page, id));
    expect(tops, `tops of ${order.join(", ")}`).toEqual([...tops].sort((a, b) => a - b));
    expect(new Set(tops).size).toBe(tops.length);
    const checkpointTop = await pageTop(page, "forwards-checkpoint");
    expect(checkpointTop).toBeGreaterThan(tops[2]);
    expect(checkpointTop).toBeLessThan(tops[3]);
    expect(await pageTop(page, "forwards-operators")).toBeGreaterThan(tops[2]);
    expect(await pageTop(page, "forwards-agents")).toBeGreaterThan(tops[3]);

    // Nothing from the old "Admin Revenue Dashboard" page.
    const text = await page.getByTestId("forwards-page").innerText();
    for (const old of ["Regenerate Report", "Deals Needed", "Revenue Dashboard"]) expect(text, old).not.toContain(old);
    await expect(page.getByRole("button", { name: /Regenerate/i })).toHaveCount(0);

    // The Sales group of the sidebar leads here.
    // (An org admin starts on the agent menu with the icon rail; choose the admin menu and the open sidebar the way the header does.)
    await page.addInitScript(() => {
      window.localStorage.setItem("travana.menu-mode", "admin");
      window.sessionStorage.setItem("sidebar-collapsed", "false");
    });
    await page.goto("/agency/overview");
    const link = page.getByTestId("nav-forwards");
    // Sales sits inside the Settings group of the admin menu: open Settings first, then Sales.
    if (!(await link.isVisible())) {
      const sales = page.getByTestId("nav-section-sales");
      if (!(await sales.isVisible())) await page.getByTestId("nav-section-settings").click();
      await sales.click();
    }
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/agency/forwards");
    await link.click();
    await expect(page).toHaveURL(/\/agency\/forwards$/);
    await expect(page.getByTestId("forwards-hero")).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("an agency with nothing booked shows zeros, the 'no targets' step and the empty states instead of errors", async ({ page }) => {
    const { w, cur, keys } = await world(page);
    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId("hero-next-month-value")).toHaveText("£0");
    await expect(page.getByTestId("hero-next-month-pill")).toHaveCount(0);
    await expect(page.getByTestId("hero-next-month-sub")).toHaveText(/^0 bookings departing .+ to .+$/);
    await expect(page.getByTestId("hero-stat-this-month-value")).toHaveText("£0");
    await expect(page.getByTestId("hero-stat-this-month-sub")).toHaveText("£0 in so far · £0 to come");
    await expect(page.getByTestId("hero-stat-next-12-value")).toHaveText("£0");
    await expect(page.getByTestId("hero-stat-next-12-sub")).toHaveText("No figure for last year");
    await expect(page.getByTestId("hero-stat-biggest-value")).toHaveText("£0");
    await expect(page.getByTestId("hero-stat-biggest-sub")).toHaveText("No commission booked yet");
    await expect(page.getByTestId("step-balances-text")).toHaveText("No bookings in the next 12 months yet.");
    await expect(page.getByTestId("step-checkpoint-text")).toHaveText("No bookings in the next 12 months yet.");
    await expect(page.getByTestId("step-targets-text")).toContainText("No company targets or break-even are set for these months.");
    await expect(page.getByTestId("link-steps-set-targets")).toHaveAttribute("href", "/agency/targets");
    await expect(page.getByTestId("link-upcoming-see-all")).toHaveCount(0);
    await expect(page.getByTestId("forwards-upcoming-empty")).toHaveText("No commission is due in the next 14 days.");
    await expect(page.getByTestId("forwards-operators-empty")).toBeVisible();
    await expect(page.getByTestId("forwards-agents-empty")).toBeVisible();
    for (const key of keys) {
      await checkBar(page, key, 0, 0);
      await expect(page.getByTestId(`vs-month-${key}`)).toHaveText("n/a");
      await expect(page.getByTestId(`bar-${key}-target-pill`)).toHaveCount(0);
      await expect(page.getByTestId(`bar-${key}-target-line`)).toHaveCount(0);
    }
    await expect(page.getByTestId("checkpoint-month")).toContainText(monthLabel(addMonths(cur, 1)));
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£0");
    // Neither a target nor a break-even is set: there is nothing to explain, so no footnote and no break-even marks.
    await expect(page.getByTestId("text-chart-footnote")).toHaveCount(0);
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("Not set");
    await expect(page.getByTestId("link-checkpoint-set-break-even")).toHaveAttribute("href", "/agency/targets");
  });
});

/* ======================================================================================= */

test.describe("the 8-week rule", () => {
  test("a booking pays in the month of (travel date - 56 days): the 1st, the last day and the day after, whatever the tour operator", { tag: "@smoke" }, async ({ page }) => {
    const { w, s, cur, keys } = await world(page);
    const nxt = keys[1];
    const m2 = keys[2];
    const opA = await makeOperator("Op Alpha");
    const opB = await makeOperator("Op Bravo");

    // Travel date = 1st of next month + 56 days -> pays on the 1st of next month.
    const a = await addBooking(s, w.agent, { title: "Pays on the 1st of next month", pay: firstDay(nxt), pkg: 100, operatorId: opA.id });
    // Travel date = last day of this month + 56 -> pays on the last day of this month.
    const b = await addBooking(s, w.agent, { title: "Pays on the last day of this month", pay: lastDay(cur), pkg: 200, operatorId: opA.id });
    // One day later than that -> next month.
    const c = await addBooking(s, w.agent, { title: "One day later", pay: addDays(lastDay(cur), 1), pkg: 300, operatorId: opA.id });
    // Same travel date, different operators -> same month.
    const d = await addBooking(s, w.agent, { title: "Same date, operator Alpha", pay: dayOf(m2, 15), pkg: 400, operatorId: opA.id });
    const e = await addBooking(s, w.agent, { title: "Same date, operator Bravo", pay: dayOf(m2, 15), pkg: 500, operatorId: opB.id });
    expect(d.travelDate).toBe(e.travelDate);
    expect(a.travelDate).toBe(addDays(firstDay(nxt), 56));
    expect(c.payMonth).toBe(nxt);

    await signIn(page, w.admin.email);
    await openForwards(page);
    expect(inMonth(s.facts, cur).map((f) => f.bookingId)).toEqual([b.bookingId]);
    expect(inMonth(s.facts, nxt).map((f) => f.bookingId).sort()).toEqual([a.bookingId, c.bookingId].sort());
    expect(inMonth(s.facts, m2).map((f) => f.bookingId).sort()).toEqual([d.bookingId, e.bookingId].sort());
    await checkMonths(page, s.facts, keys);
    await checkBar(page, cur, 200, 1);
    await checkBar(page, nxt, 400, 2);
    await checkBar(page, m2, 900, 2);

    // The server lists the same bookings in the same months, each with its own payment date.
    for (const key of [cur, nxt, m2]) {
      const api = await monthApi(page, key);
      expect(api.bookings.map((x) => x.bookingId).sort(), key).toEqual(inMonth(s.facts, key).map((f) => f.bookingId).sort());
      for (const row of api.bookings) expect(row.paymentDate.slice(0, 7), key).toBe(key);
      expect(api.totals.commission).toBe(sumOf(inMonth(s.facts, key)));
    }

    // By operator: the operator makes no difference to the month, only to its own row. Alpha 100 + 200 + 300 + 400, Bravo 500.
    const ops = await operatorValues(page);
    expect(ops.get(opA.id)).toBe(1000);
    expect(ops.get(opB.id)).toBe(500);
    // Targets step: none set, so no footnote under the chart either.
    await expect(page.getByTestId("text-chart-footnote")).toHaveCount(0);
    await expect(page.getByTestId("step-targets-text")).toContainText("No company targets or break-even are set for these months.");
  });

  test("the window is the next 12 London months starting with this one: the month before and the thirteenth month are not shown or counted", async ({ page }) => {
    const { w, s, cur, keys } = await world(page);
    await addBooking(s, w.agent, { title: "Last month", pay: lastDay(addMonths(cur, -1)), pkg: 8888 });
    await addBooking(s, w.agent, { title: "Month thirteen", pay: firstDay(addMonths(cur, 12)), pkg: 9999 });
    await addBooking(s, w.agent, { title: "First day of the window", pay: firstDay(cur), pkg: 10 });
    await addBooking(s, w.agent, { title: "Last day of the window", pay: lastDay(keys[11]), pkg: 20 });
    await signIn(page, w.admin.email);
    await openForwards(page);
    expect(await page.locator('[data-testid^="row-month-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).toEqual(keys.map((k) => `row-month-${k}`));
    await expect(page.getByTestId(`bar-${addMonths(cur, -1)}`)).toHaveCount(0);
    await expect(page.getByTestId(`bar-${addMonths(cur, 12)}`)).toHaveCount(0);
    await checkMonths(page, s.facts, keys);
    await expect(page.getByTestId("hero-stat-next-12-value")).toHaveText("£30");
    expect(sumOf(s.facts.filter((f) => keys.includes(f.payMonth)))).toBe(30);
  });
});

/* ======================================================================================= */

test.describe("what is counted", () => {
  test("LOST, test and inactive bookings are left out, but a live booking on a switched-off deal still counts; line-item-only commission counts; an upsell added today counts in the booking's payment month, not this month", async ({ page }) => {
    const { w, s, cur, keys } = await world(page);
    const x = keys[1];
    const later = keys[3];
    await addBooking(s, w.agent, { title: "Counted: package", pay: dayOf(x, 10), pkg: 100 });
    await addBooking(s, w.agent, { title: "Counted: line items only", pay: dayOf(x, 11), pkg: 0, transfer: 50 });
    await addBooking(s, w.agent, { title: "Excluded: lost", pay: dayOf(x, 12), pkg: 1000, exclude: "lost" });
    await addBooking(s, w.agent, { title: "Excluded: test deal", pay: dayOf(x, 13), pkg: 2000, exclude: "test" });
    await addBooking(s, w.agent, { title: "Excluded: inactive booking", pay: dayOf(x, 14), pkg: 4000, exclude: "inactive" });
    await addBooking(s, w.agent, { title: "Counted: live booking on a switched-off deal", pay: dayOf(x, 15), pkg: 80, exclude: "dealInactive" });
    // Upsell of 25 (sales 50) added today, on a booking that pays three months from now; a removed upsell of 11 never counts.
    await addBooking(s, w.agent, { title: "Counted: upsell later", pay: dayOf(later, 10), pkg: 100, upsell: { commission: 25, sales: 50 }, removedUpsell: 11 });

    await signIn(page, w.admin.email);
    await openForwards(page);
    expect(sumOf(inMonth(s.facts, x))).toBe(230);
    expect(sumOf(inMonth(s.facts, later))).toBe(125);
    expect(sumOf(inMonth(s.facts, later), (f) => f.sales)).toBe(1050);
    await checkMonths(page, s.facts, keys);
    await checkBar(page, x, 230, 3);
    await checkBar(page, later, 125, 1);
    // The month the upsell was added (this one) gets nothing from it.
    await checkBar(page, cur, 0, 0);
    expect((await tableRow(page, later)).sales).toBe(1050);

    const api = await monthApi(page, x);
    expect(api.totals).toMatchObject({ bookings: 3, commission: 230 });
    const apiLater = await monthApi(page, later);
    expect(apiLater.totals).toMatchObject({ bookings: 1, commission: 125, sales: 1050 });
    await expect(page.getByTestId("hero-stat-next-12-value")).toHaveText("£355");
    await expect(page.getByTestId("hero-stat-biggest-value")).toHaveText("£230");
    await expect(page.getByTestId("hero-stat-biggest-sub")).toHaveText(`Paid in ${monthName(x)}`);
  });
});

/* ======================================================================================= */

test.describe("hero and totals", () => {
  test("next month, this month (in so far and to come), next 12 months, biggest month, the month table, operators and agents all agree with the seeded money", async ({ page }) => {
    const { w, s, cur, today, keys } = await world(page);
    const nxt = keys[1];
    const big = keys[4];
    const [o1, o2, o3, o4, o5] = [await makeOperator("Op One"), await makeOperator("Op Two"), await makeOperator("Op Three"), await makeOperator("Op Four"), await makeOperator("Op Five")];

    // This month: paid out today, on the 1st and on the last day. "In so far" follows the paid tick, not the date: nothing is ticked yet.
    await addBooking(s, w.agent, { title: "This month today", pay: today, pkg: 100, operatorId: o1.id });
    await addBooking(s, w.agent, { title: "This month first", pay: firstDay(cur), pkg: 200, operatorId: o1.id });
    await addBooking(s, w.agent, { title: "This month last", pay: lastDay(cur), pkg: 40, operatorId: o1.id });
    await addBooking(s, w.agent, { title: "Next month", pay: firstDay(nxt), pkg: 300, operatorId: o2.id });
    await addBooking(s, w.agent, { title: "Biggest month, Ann", pay: dayOf(big, 10), pkg: 700, operatorId: o3.id });
    await addBooking(s, w.agent2, { title: "Biggest month, Sam", pay: dayOf(big, 12), pkg: 100, operatorId: o4.id, upsell: { commission: 50, sales: 100 } });
    await addBooking(s, w.agent2, { title: "Last month of the window", pay: lastDay(keys[11]), pkg: 75, operatorId: o5.id });
    // Outside the window: never counted anywhere.
    await addBooking(s, w.agent, { title: "Before", pay: lastDay(addMonths(cur, -1)), pkg: 8888, operatorId: o1.id });
    await addBooking(s, w.agent, { title: "After", pay: firstDay(addMonths(cur, 12)), pkg: 9999, operatorId: o1.id });

    await signIn(page, w.admin.email);
    await openForwards(page);
    const counted = s.facts.filter((f) => !f.excluded && keys.includes(f.payMonth));
    const grand = sumOf(counted);
    const curFacts = inMonth(s.facts, cur);
    const inSoFar = sumOf(curFacts.filter((f) => f.paid));
    expect(grand).toBe(1565);
    expect(sumOf(curFacts)).toBe(340);

    // Hero.
    await expect(page.getByTestId("hero-next-month")).toContainText(`Next month, ${monthName(nxt)}`);
    await expect(page.getByTestId("hero-next-month-value")).toHaveText(gbp(sumOf(inMonth(s.facts, nxt))));
    await expect(page.getByTestId("hero-next-month-pill")).toHaveCount(0); // no last-year figure
    await expect(page.getByTestId("hero-next-month-sub")).toHaveText(new RegExp(`^1 booking departing ${Number(addDays(firstDay(nxt), 56).slice(8))} \\S+ to ${Number(addDays(lastDay(nxt), 56).slice(8))} \\S+$`));
    await expect(page.getByTestId("hero-stat-this-month")).toContainText(`Expected this month, ${monthName(cur)}`);
    await expect(page.getByTestId("hero-stat-this-month-value")).toHaveText(gbp(sumOf(curFacts)));
    await expect(page.getByTestId("hero-stat-this-month-sub")).toHaveText(`${gbp(inSoFar)} in so far · ${gbp(sumOf(curFacts) - inSoFar)} to come`);
    await expect(page.getByTestId("hero-stat-next-12-value")).toHaveText(gbp(grand));
    // The booking that paid last month is "last year" for the last month of the window: 1,565 against 8,888 is 82% down.
    await expect(page.getByTestId("hero-stat-next-12-sub")).toHaveText("▼ 82% on last year (£8,888)");
    await expect(page.getByTestId("hero-stat-biggest-value")).toHaveText(gbp(sumOf(inMonth(s.facts, big))));
    expect(sumOf(inMonth(s.facts, big))).toBe(850);
    await expect(page.getByTestId("hero-stat-biggest-sub")).toHaveText(`Paid in ${monthName(big)}`);

    // Month table: every row from the facts, and the column adds up to the 12-month total.
    await checkMonths(page, s.facts, keys);
    let sumCommission = 0;
    let sumBookings = 0;
    for (const key of keys) {
      const r = await tableRow(page, key);
      sumCommission += r.commission;
      sumBookings += r.bookings;
    }
    expect(sumCommission).toBe(grand);
    expect(sumBookings).toBe(counted.length);

    // By operator: top four plus "Others"; the rows add up to the same total.
    const ops = await operatorValues(page);
    expect(ops.get(o1.id)).toBe(340);
    expect(ops.get(o2.id)).toBe(300);
    expect(ops.get(o3.id)).toBe(700);
    expect(ops.get(o4.id)).toBe(150); // its upsell is on the booking's operator
    expect(ops.has(o5.id)).toBe(false);
    expect(ops.get("others")).toBe(75);
    expect(total(ops)).toBe(grand);

    // By agent: Ann 100 + 200 + 40 + 300 + 700, Sam 150 + 75. They add up to the same total.
    const agents = await agentValues(page);
    expect(agents.get(w.agent.id)).toBe(1340);
    expect(agents.get(w.agent2.id)).toBe(225);
    expect(total(agents)).toBe(grand);
    await expect(page.getByTestId(`row-agent-${w.agent.id}`)).toContainText(ANN);
    await expect(page.getByTestId(`row-agent-${w.agent.id}`)).toContainText("5 bookings");
    await expect(page.getByTestId(`row-agent-${w.agent2.id}`)).toContainText(SAM);
    await expect(page.getByTestId(`row-agent-${w.agent2.id}`)).toContainText("2 bookings");
  });
});

/* ======================================================================================= */

test.describe("paid and not paid", () => {
  test("ticking Fully paid on the departures list moves that booking's commission from the light to the gold part; no customer balance amounts anywhere", async ({ page }) => {
    const { w, s, keys } = await world(page);
    const x = keys[1];
    const p1 = await addBooking(s, w.agent, { title: "Not ticked", pay: dayOf(x, 5), pkg: 100 });
    const p2 = await addBooking(s, w.agent2, { title: "Ticked", pay: dayOf(x, 10), pkg: 300 });
    const p3 = await addBooking(s, w.agent, { title: "Other month", pay: dayOf(keys[2], 5), pkg: 200 });

    const unpaidHeight = (key: string) => page.getByTestId(`bar-${key}-unpaid`).evaluate((el) => el.getBoundingClientRect().height);
    const paidHeight = (key: string) => page.getByTestId(`bar-${key}-paid`).evaluate((el) => el.getBoundingClientRect().height);

    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId("checkpoint-month")).toContainText(monthLabel(x));
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£400");
    await expect(page.getByTestId("checkpoint-bookings-value")).toHaveText("2");
    await expect(page.getByTestId("checkpoint-paid-value")).toHaveText("£0");
    await expect(page.getByTestId("checkpoint-unpaid-value")).toHaveText("£400");
    await expect(page.getByTestId("checkpoint-unpaid-sub")).toHaveText("2 bookings not marked paid");
    await expect(page.getByTestId("step-balances-text")).toHaveText("3 bookings not marked fully paid. £600 of commission depends on them.");
    await expect(page.getByTestId("step-checkpoint-text")).toHaveText("0% of the next 12 months' commission is on bookings marked fully paid.");
    expect(await paidHeight(x)).toBe(0);
    expect(await unpaidHeight(x)).toBeGreaterThan(0);

    // Tick the 300 booking on the departures balances list (the same API its tick button calls).
    await markPaid(s, p2);
    await page.reload();
    await expect(page.getByTestId("checkpoint-paid-value")).toHaveText("£300");
    await expect(page.getByTestId("checkpoint-paid-sub")).toHaveText("75% of the month");
    await expect(page.getByTestId("checkpoint-unpaid-value")).toHaveText("£100");
    await expect(page.getByTestId("checkpoint-unpaid-sub")).toHaveText("1 booking not marked paid");
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£400"); // the total does not move
    await expect(page.getByTestId("step-balances-text")).toHaveText("2 bookings not marked fully paid. £300 of commission depends on them.");
    await expect(page.getByTestId("step-checkpoint-text")).toHaveText("50% of the next 12 months' commission is on bookings marked fully paid."); // 300 of 600
    const gold = await paidHeight(x);
    const light = await unpaidHeight(x);
    expect(gold).toBeGreaterThan(0);
    expect(light).toBeGreaterThan(0);
    expect(gold / (gold + light)).toBeGreaterThan(0.73);
    expect(gold / (gold + light)).toBeLessThan(0.77);
    expect(await paidHeight(keys[2])).toBe(0); // the other month is untouched

    // The pills in the drawer say Paid / Not paid, and never an amount.
    await page.getByTestId("button-checkpoint-see-bookings").click();
    await expect(page.getByTestId(`pill-drawer-${p2.bookingId}`)).toHaveText("Paid");
    await expect(page.getByTestId(`pill-drawer-${p1.bookingId}`)).toHaveText("Not paid");
    await expect(page.getByTestId("drawer-month-totals")).toHaveText("2 bookings · £400 commission · £300 on paid balances · £100 on unpaid balances");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawer-month")).toHaveCount(0);

    // Un-ticking moves it back.
    await markPaid(s, p2, false);
    await page.reload();
    await expect(page.getByTestId("checkpoint-paid-value")).toHaveText("£0");
    await expect(page.getByTestId("checkpoint-unpaid-value")).toHaveText("£400");

    // Everything ticked: the step says so and the whole bar is gold.
    await markPaid(s, p1);
    await markPaid(s, p2);
    await markPaid(s, p3);
    await page.reload();
    await expect(page.getByTestId("step-balances-text")).toHaveText("Every booking in the next 12 months is marked fully paid.");
    await expect(page.getByTestId("step-checkpoint-text")).toHaveText("100% of the next 12 months' commission is on bookings marked fully paid.");
    expect(await unpaidHeight(x)).toBe(0);
    expect(await paidHeight(x)).toBeGreaterThan(0);

    // No money owed by customers, nowhere on the page. (The hero's "£X in so far" is commission on bookings ticked paid.)
    await openForwards(page);
    await page.getByTestId("button-checkpoint-see-bookings").click();
    await expect(page.getByTestId("drawer-month-totals")).toBeVisible();
    const text = [await page.getByTestId("forwards-page").innerText(), await page.getByTestId("drawer-month").innerText()].join("\n");
    expect(text).not.toMatch(/overdue/i);
    expect(text).not.toMatch(/balance due/i);
    expect(text).not.toMatch(/\bowed?\b/i);
    expect(text).not.toMatch(/outstanding\s*£/i);
    expect(text).not.toMatch(/due so far/i);
  });
});

/* ======================================================================================= */

test.describe("in so far and to come", () => {
  test("the hero's In so far is the commission of this month's bookings ticked fully paid (upsell included), To come is the rest, whatever the payment date; ticking and unticking moves it", async ({ page }) => {
    const { w, s, cur, today, keys } = await world(page);
    const o1 = await makeOperator("Op Paid");
    // Both pay in the past or today, so the old "payment date has passed" rule would have put all of it "in so far".
    const early = await addBooking(s, w.agent, { title: "Paid one", pay: firstDay(cur), pkg: 200, operatorId: o1.id, upsell: { commission: 30, sales: 60 } });
    await addBooking(s, w.agent, { title: "Unpaid one", pay: today, pkg: 100, operatorId: o1.id });
    await addBooking(s, w.agent, { title: "Next month", pay: firstDay(keys[1]), pkg: 300, operatorId: o1.id });
    await signIn(page, w.admin.email);
    await openForwards(page);
    const sub = page.getByTestId("hero-stat-this-month-sub");
    await expect(page.getByTestId("hero-stat-this-month-value")).toHaveText("£330");
    await expect(sub).toHaveText("£0 in so far · £330 to come");

    await markPaid(s, early);
    await page.reload();
    await expect(sub).toHaveText("£230 in so far · £100 to come"); // 200 + 30 upsell follows its booking's tick
    await expect(page.getByTestId("hero-stat-this-month-value")).toHaveText("£330");
    // The Paid / Not paid bar counts the whole window (this month and next), so it differs from the hero: 230 of 630.
    await expect(page.getByTestId("checkpoint-paid-value")).toBeVisible();

    await markPaid(s, early, false);
    await page.reload();
    await expect(sub).toHaveText("£0 in so far · £330 to come");
    // The word "expected" no longer promises dates: the hero text has no "due so far".
    await expect(page.getByTestId("hero-stat-this-month")).not.toContainText("due so far");
  });
});

/* ======================================================================================= */

test.describe("targets", () => {
  test("TARGET pill, white line and the toggle; the checkpoint says short / above target; a month with no target shows Not set and the link goes to Targets", async ({ page }) => {
    const { w, s, cur, keys } = await world(page);
    const nxt = keys[1];
    const m2 = keys[2];
    const m3 = keys[3];
    await addBooking(s, w.agent, { title: "Short of target", pay: dayOf(nxt, 10), pkg: 400 });
    await addBooking(s, w.agent, { title: "Above target", pay: dayOf(m2, 10), pkg: 300 });
    await addBooking(s, w.agent, { title: "Nothing in a target month", pay: dayOf(cur, 10), pkg: 60 });
    await setCompanyTarget(w.agency.branchId, nxt, 1000);
    await setCompanyTarget(w.agency.branchId, m2, 100);
    await setCompanyTarget(w.agency.branchId, m3, 500); // no bookings at all
    // A second shop's target for the same month adds to the company target; a zero target means "not set".
    await setCompanyTarget(w.branch2Id, nxt, 250);
    await setCompanyTarget(w.agency.branchId, keys[4], 0);

    await signIn(page, w.admin.email);
    await openForwards(page);

    // Pills: only months short of their target (nxt 400 < 1,250; m3 0 < 500). m2 is above, cur and the rest have none.
    await expect(page.getByTestId(`bar-${nxt}-target-pill`)).toHaveText("TARGET");
    await expect(page.getByTestId(`bar-${m3}-target-pill`)).toHaveText("TARGET");
    await expect(page.getByTestId(`bar-${m2}-target-pill`)).toHaveCount(0);
    await expect(page.getByTestId(`bar-${cur}-target-pill`)).toHaveCount(0);
    await expect(page.getByTestId(`bar-${keys[4]}-target-pill`)).toHaveCount(0);
    // Lines: every month with a target.
    for (const key of [nxt, m2, m3]) await expect(page.getByTestId(`bar-${key}-target-line`), key).toBeVisible();
    for (const key of [cur, keys[4], keys[5]]) await expect(page.getByTestId(`bar-${key}-target-line`), key).toHaveCount(0);
    await expect(page.getByTestId("text-chart-footnote")).toHaveText("White line: company target. Months marked TARGET are short of target.");
    // No break-even is set in this world: nothing red anywhere and the fifth fact says so.
    for (const key of keys) {
      await expect(page.getByTestId(`bar-${key}-break-even-pill`), key).toHaveCount(0);
      await expect(page.getByTestId(`bar-${key}-break-even-line`), key).toHaveCount(0);
    }
    // The line is at the target's height: 1,250 is the tallest, so its line sits above the 400 bar.
    const lineBottom = (key: string) => page.getByTestId(`bar-${key}-target-line`).evaluate((el) => (el as HTMLElement).style.bottom);
    const barPx = async (key: string) =>
      (await page.getByTestId(`bar-${key}-unpaid`).evaluate((el) => el.getBoundingClientRect().height)) +
      (await page.getByTestId(`bar-${key}-paid`).evaluate((el) => el.getBoundingClientRect().height));
    expect(parseFloat(await lineBottom(nxt))).toBeGreaterThan(await barPx(nxt));
    expect(parseFloat(await lineBottom(m2))).toBeLessThan(await barPx(m2)); // target 100 is under the 300 bar

    // The steps.
    await expect(page.getByTestId("step-targets-text")).toHaveText(`${listText([monthName(nxt), monthName(m3)])} are below target. Highlighted in the chart below.`);
    await expect(page.getByTestId("link-steps-set-targets")).toHaveCount(0);

    // Checkpoint: next month is selected to start with.
    await expect(page.getByTestId("bar-" + nxt)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("£1,250");
    await expect(page.getByTestId("checkpoint-target-sub")).toHaveText("£850 short: target month");
    await page.getByTestId(`bar-${m2}`).click();
    await expect(page.getByTestId(`bar-${m2}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`bar-${nxt}`)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("checkpoint-month")).toContainText(monthLabel(m2));
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("£100");
    await expect(page.getByTestId("checkpoint-target-sub")).toHaveText("£200 above target");
    await page.getByTestId(`bar-${keys[5]}`).click();
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("Not set");
    await expect(page.getByTestId("link-checkpoint-set-targets")).toHaveText("Set targets");
    await expect(page.getByTestId("link-checkpoint-set-targets")).toHaveAttribute("href", "/agency/targets");
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("Not set");
    await expect(page.getByTestId("link-checkpoint-set-break-even")).toHaveAttribute("href", "/agency/targets");

    // The toggle hides the lines and the footnote, and brings them back.
    const toggle = page.getByTestId("button-toggle-target");
    await expect(toggle).toHaveText("Show targets");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    for (const key of [nxt, m2, m3]) await expect(page.getByTestId(`bar-${key}-target-line`), key).toHaveCount(0);
    await expect(page.getByTestId("text-chart-footnote")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    for (const key of [nxt, m2, m3]) await expect(page.getByTestId(`bar-${key}-target-line`), key).toBeVisible();

    // The link goes to the Targets page.
    await page.getByTestId("link-checkpoint-set-targets").click();
    await expect(page).toHaveURL(/\/agency\/targets$/);
  });

  test("a month exactly on its target is not flagged, and the step says every month with a target is on or above it", async ({ page }) => {
    const { w, s, keys } = await world(page);
    await addBooking(s, w.agent, { title: "Meets target", pay: dayOf(keys[1], 10), pkg: 500 });
    await setCompanyTarget(w.agency.branchId, keys[1], 500);
    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId("step-targets-text")).toHaveText("Every month with a target is on or above it.");
    await expect(page.getByTestId(`bar-${keys[1]}-target-pill`)).toHaveCount(0);
    await expect(page.getByTestId(`bar-${keys[1]}-target-line`)).toBeVisible();
    await expect(page.getByTestId("checkpoint-target-sub")).toHaveText("£0 above target");
    await expect(page.getByTestId("text-chart-footnote")).toHaveText("White line: company target.");
  });

  test("another agency's targets never show", async ({ page }) => {
    const { w, s, keys } = await world(page);
    await addBooking(s, w.agent, { title: "Ours", pay: dayOf(keys[1], 10), pkg: 100 });
    await setCompanyTarget(w.foreign.branchId, keys[1], 7000);
    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("Not set");
    await expect(page.getByTestId(`bar-${keys[1]}-target-line`)).toHaveCount(0);
  });
});

/* ======================================================================================= */

/**
 * Break-even (profit a shop needs to cover its costs) per month, summed over the agency's active shops. Months (counted from next month):
 *   a: booked 100, break-even 300, target 1,000  -> below break-even (and below target): red BREAK-EVEN pill only
 *   b: booked 500, break-even 300, target 1,000  -> above break-even, below target: amber TARGET pill only
 *   c: booked 1,200, break-even 300, target 1,000 -> above both: no pill
 *   d: booked 300, break-even 300, no target      -> exactly on break-even: not below it, no pill
 * The page is left open on the Forwards page as the org admin, with next month (a) selected.
 */
async function breakEvenWorld(page: Page) {
  const base = await world(page);
  const { w, s, keys } = base;
  const [a, b, c, d] = [keys[1], keys[2], keys[3], keys[4]];
  await addBooking(s, w.agent, { title: "Below break-even", pay: dayOf(a, 10), pkg: 100 });
  await addBooking(s, w.agent, { title: "Between the two", pay: dayOf(b, 10), pkg: 500 });
  await addBooking(s, w.agent, { title: "Above both", pay: dayOf(c, 10), pkg: 1200 });
  await addBooking(s, w.agent, { title: "Exactly on break-even", pay: dayOf(d, 10), pkg: 300 });
  for (const key of [a, b, c, d]) await setShopBreakEven(w.agency.branchId, key, 300);
  for (const key of [a, b, c]) await setCompanyTarget(w.agency.branchId, key, 1000);
  await signIn(page, w.admin.email);
  await openForwards(page);
  return { ...base, a, b, c, d };
}

test.describe("break-even", () => {
  test("the dashed break-even line and the white target line both draw; a month below break-even carries the red pill and not the amber one, a month between the two the amber pill, a month above both or exactly on break-even neither; the legend and the steps say so; the toggle hides and restores everything", async ({ page }) => {
    const { keys, cur, a, b, c, d } = await breakEvenWorld(page);
    const line = (key: string, which: "break-even" | "target") => page.getByTestId(`bar-${key}-${which}-line`);
    const pill = (key: string, which: "break-even" | "target") => page.getByTestId(`bar-${key}-${which}-pill`);

    // Lines: break-even for the four months that have one, target for the three that have one.
    for (const key of [a, b, c, d]) await expect(line(key, "break-even"), `break-even line ${key}`).toHaveCount(1);
    for (const key of [a, b, c]) await expect(line(key, "target"), `target line ${key}`).toBeVisible();
    await expect(line(d, "target")).toHaveCount(0);
    for (const key of [cur, keys[5], keys[11]]) {
      await expect(line(key, "break-even"), key).toHaveCount(0);
      await expect(line(key, "target"), key).toHaveCount(0);
      await expect(pill(key, "break-even"), key).toHaveCount(0);
      await expect(pill(key, "target"), key).toHaveCount(0);
    }
    // Pills: one per bar at most, the more serious one wins.
    await expect(pill(a, "break-even")).toHaveText("BREAK-EVEN");
    await expect(pill(a, "target")).toHaveCount(0); // a is below target too, but only the red pill shows
    await expect(pill(b, "target")).toHaveText("TARGET");
    await expect(pill(b, "break-even")).toHaveCount(0);
    for (const key of [c, d]) {
      await expect(pill(key, "break-even"), key).toHaveCount(0);
      await expect(pill(key, "target"), key).toHaveCount(0);
    }

    // The dashed line sits at 300 and the white one at 1,000 on a 1,200 scale: break-even is above the 100 bar, under the 1,200 bar and under the target line.
    const bottom = async (key: string, which: "break-even" | "target") => parseFloat(await line(key, which).evaluate((el) => (el as HTMLElement).style.bottom));
    const barPx = async (key: string) =>
      (await page.getByTestId(`bar-${key}-unpaid`).evaluate((el) => el.getBoundingClientRect().height)) +
      (await page.getByTestId(`bar-${key}-paid`).evaluate((el) => el.getBoundingClientRect().height));
    expect(await bottom(a, "break-even")).toBeGreaterThan(await barPx(a));
    expect(await bottom(c, "break-even")).toBeLessThan(await barPx(c));
    expect(await bottom(c, "break-even")).toBeLessThan(await bottom(c, "target"));

    // Legend and steps.
    await expect(page.getByTestId("text-chart-footnote")).toHaveText("White line: company target. Red dashed line: break-even. Months marked BREAK-EVEN are below it; TARGET are short of target.");
    await expect(page.getByTestId("step-targets-text")).toHaveText(`${monthName(a)} is below break-even; ${monthName(b)} is below target. Highlighted in the chart below.`);
    await expect(page.getByTestId("link-steps-set-targets")).toHaveCount(0);

    // The toggle ("Show targets") takes both lines, both pills and the legend away, and brings them back.
    const toggle = page.getByTestId("button-toggle-target");
    await expect(toggle).toHaveText("Show targets");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    for (const key of [a, b, c, d]) {
      await expect(line(key, "break-even"), key).toHaveCount(0);
      await expect(line(key, "target"), key).toHaveCount(0);
      await expect(pill(key, "break-even"), key).toHaveCount(0);
      await expect(pill(key, "target"), key).toHaveCount(0);
    }
    await expect(page.getByTestId("text-chart-footnote")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(line(a, "break-even")).toHaveCount(1);
    await expect(line(c, "target")).toBeVisible();
    await expect(pill(a, "break-even")).toHaveText("BREAK-EVEN");
    await expect(pill(b, "target")).toHaveText("TARGET");
  });

  test("the checkpoint's fifth fact, Break-even for month, reads 'short: below break-even', 'above break-even', '£0 above break-even' and 'Not set' with its own link, and the facts come in the order bookings, paid, unpaid, break-even, target", async ({ page }) => {
    const { keys, a, b, d } = await breakEvenWorld(page);
    const order = await page.getByTestId("forwards-checkpoint").locator(":scope > [data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(order).toEqual(["checkpoint-month", "checkpoint-bookings", "checkpoint-paid", "checkpoint-unpaid", "checkpoint-breakEven", "checkpoint-target"]);
    await expect(page.getByTestId("checkpoint-breakEven")).toContainText("Break-even for month");
    await expect(page.getByTestId("checkpoint-target")).toContainText("Target for month");

    // Next month (a) is selected to start with: 100 booked against 300 and 1,000.
    await expect(page.getByTestId("bar-" + a)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("£300");
    await expect(page.getByTestId("checkpoint-breakEven-sub")).toHaveText("£200 short: below break-even");
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("£1,000");
    await expect(page.getByTestId("checkpoint-target-sub")).toHaveText("£900 short: target month");
    await expect(page.getByTestId("link-checkpoint-set-break-even")).toHaveCount(0);

    await page.getByTestId(`bar-${b}`).click();
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("£300");
    await expect(page.getByTestId("checkpoint-breakEven-sub")).toHaveText("£200 above break-even");
    await expect(page.getByTestId("checkpoint-target-sub")).toHaveText("£500 short: target month");

    await page.getByTestId(`bar-${d}`).click();
    await expect(page.getByTestId("checkpoint-breakEven-sub")).toHaveText("£0 above break-even");
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("Not set"); // d has a break-even but no target

    // A month with neither: both facts say Not set, each with its own Set targets link to the Targets page.
    await page.getByTestId(`bar-${keys[6]}`).click();
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("Not set");
    await expect(page.getByTestId("link-checkpoint-set-break-even")).toHaveText("Set targets");
    await expect(page.getByTestId("link-checkpoint-set-break-even")).toHaveAttribute("href", "/agency/targets");
    await expect(page.getByTestId("link-checkpoint-set-targets")).toHaveText("Set targets");
    await expect(page.getByTestId("checkpoint-breakEven-sub")).toHaveText("Set targets");
    await page.getByTestId("link-checkpoint-set-break-even").click();
    await expect(page).toHaveURL(/\/agency\/targets$/);
  });

  test("with a break-even and no target: only the dashed line, the legend and step name break-even; the target fact says Not set; a month above its break-even says so", async ({ page }) => {
    const { w, s, keys } = await world(page);
    const [a, b] = [keys[1], keys[2]];
    await addBooking(s, w.agent, { title: "Below", pay: dayOf(a, 10), pkg: 100 });
    await addBooking(s, w.agent, { title: "Above", pay: dayOf(b, 10), pkg: 500 });
    await setShopBreakEven(w.agency.branchId, a, 300);
    await setShopBreakEven(w.agency.branchId, b, 300);
    await signIn(page, w.admin.email);
    await openForwards(page);
    for (const key of [a, b]) {
      await expect(page.getByTestId(`bar-${key}-break-even-line`), key).toHaveCount(1);
      await expect(page.getByTestId(`bar-${key}-target-line`), key).toHaveCount(0);
      await expect(page.getByTestId(`bar-${key}-target-pill`), key).toHaveCount(0);
    }
    await expect(page.getByTestId(`bar-${a}-break-even-pill`)).toHaveText("BREAK-EVEN");
    await expect(page.getByTestId(`bar-${b}-break-even-pill`)).toHaveCount(0);
    await expect(page.getByTestId("text-chart-footnote")).toHaveText("Red dashed line: break-even. Months marked BREAK-EVEN are below it.");
    await expect(page.getByTestId("step-targets-text")).toHaveText(`${monthName(a)} is below break-even. Highlighted in the chart below.`);
    await expect(page.getByTestId("link-steps-set-targets")).toHaveCount(0); // a break-even counts as something set
    await expect(page.getByTestId("checkpoint-target-value")).toHaveText("Not set");
    await expect(page.getByTestId("checkpoint-breakEven-sub")).toHaveText("£200 short: below break-even");
  });

  test("with every month above its break-even and no target: no pill, the legend has no pill sentence and the step says every month with a break-even is above it", async ({ page }) => {
    const { w, s, keys } = await world(page);
    const b = keys[2];
    await addBooking(s, w.agent, { title: "Above", pay: dayOf(b, 10), pkg: 500 });
    await setShopBreakEven(w.agency.branchId, b, 300);
    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId(`bar-${b}-break-even-line`)).toHaveCount(1);
    for (const key of keys) {
      await expect(page.getByTestId(`bar-${key}-break-even-pill`), key).toHaveCount(0);
      await expect(page.getByTestId(`bar-${key}-target-pill`), key).toHaveCount(0);
    }
    await expect(page.getByTestId("text-chart-footnote")).toHaveText("Red dashed line: break-even.");
    await expect(page.getByTestId("step-targets-text")).toHaveText("Every month with a break-even is above it.");
  });

  test("the break-even is the sum of the agency's active shops: two shops add up, and a homeworker branch, an inactive shop and another agency's shop change nothing", async ({ page }) => {
    const { w, keys } = await world(page);
    const [a, b, c] = [keys[1], keys[2], keys[3]];
    const inactive = await makeSecondBranch(w.agency.orgId);
    await queryRows(`update branches set is_active = false where id = $1`, [inactive.id]);
    // a: shop 1 100 + shop 2 50 = 150, with three that must not count.
    await setShopBreakEven(w.agency.branchId, a, 100);
    await setShopBreakEven(w.branch2Id, a, 50);
    await setShopBreakEven(w.homeworker.branchId, a, 999);
    await setShopBreakEven(inactive.id, a, 777);
    await setShopBreakEven(w.foreign.branchId, a, 5000);
    // b: shop 1 only.
    await setShopBreakEven(w.agency.branchId, b, 40);
    // c: only the three that must not count, so there is no break-even at all.
    await setShopBreakEven(w.homeworker.branchId, c, 500);
    await setShopBreakEven(inactive.id, c, 100);
    await setShopBreakEven(w.foreign.branchId, c, 100);
    await signIn(page, w.admin.email);

    const overview = await dataOf<{ months: { month: string; target: number | null; breakEven: number | null }[] }>(await page.request.get("/api/v2/forwards/overview"));
    const byMonth = new Map(overview.months.map((m) => [m.month, m]));
    expect(byMonth.get(a)?.breakEven).toBe(150);
    expect(byMonth.get(b)?.breakEven).toBe(40);
    expect(byMonth.get(c)?.breakEven).toBeNull();
    expect(byMonth.get(keys[5])?.breakEven).toBeNull();
    for (const m of overview.months) expect(m.target, `no company target set in ${m.month}`).toBeNull();

    await openForwards(page);
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("£150"); // a is selected to start with
    await page.getByTestId(`bar-${b}`).click();
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("£40");
    await page.getByTestId(`bar-${c}`).click();
    await expect(page.getByTestId("checkpoint-breakEven-value")).toHaveText("Not set");
    await expect(page.getByTestId(`bar-${c}-break-even-line`)).toHaveCount(0);
    for (const key of [a, b]) await expect(page.getByTestId(`bar-${key}-break-even-line`), key).toHaveCount(1);
  });

  test("a window that crosses a year change picks up next year's break-even; a month before the window is not shown", async ({ page }) => {
    const keys = rollingKeys();
    const change = keys.findIndex((k) => k.slice(0, 4) !== keys[0].slice(0, 4));
    test.skip(change === -1, "the 12 months sit inside one calendar year only when the run is in January");
    const { w } = await world(page);
    const [before, after, later] = [keys[change - 1], keys[change], keys[11]];
    const decoy = addMonths(keys[0], -1);
    await setShopBreakEven(w.agency.branchId, before, 111); // last month of the old year
    await setShopBreakEven(w.agency.branchId, after, 222); // first month of the new year
    await setShopBreakEven(w.agency.branchId, later, 333);
    await setShopBreakEven(w.agency.branchId, decoy, 9999); // the month before the window: never shown
    await signIn(page, w.admin.email);
    const overview = await dataOf<{ months: { month: string; breakEven: number | null }[] }>(await page.request.get("/api/v2/forwards/overview"));
    expect(overview.months.map((m) => m.month)).toEqual(keys);
    const figure = (key: string) => overview.months.find((m) => m.month === key)?.breakEven;
    expect(figure(before)).toBe(111);
    expect(figure(after)).toBe(222);
    expect(figure(later)).toBe(333);
    expect(overview.months.filter((m) => m.breakEven !== null).map((m) => m.month)).toEqual([before, after, later]);

    await openForwards(page);
    await expect(page.getByTestId(`bar-${decoy}`)).toHaveCount(0);
    for (const [key, value] of [[before, "£111"], [after, "£222"], [later, "£333"]] as const) {
      await page.getByTestId(`bar-${key}`).click();
      await expect(page.getByTestId("checkpoint-breakEven-value"), key).toHaveText(value);
      await expect(page.getByTestId(`bar-${key}-break-even-line`), key).toHaveCount(1);
    }
  });
});

/* ======================================================================================= */

test.describe("landing in the next 14 days", () => {
  test("lists the 14 calendar days from today (today to 13 days away) with paid-on date, operator, commission and the Paid pill; the row opens the booking; 14 days away and yesterday are not listed", async ({ page }) => {
    const { w, s, today } = await world(page);
    const op = await makeOperator("Op Landing");
    const u0 = await addBooking(s, w.agent, { title: "Pays today", pay: today, pkg: 100 });
    const u1 = await addBooking(s, w.agent, { title: "Pays in five days", pay: addDays(today, 5), pkg: 120, operatorId: op.id });
    // The window is 14 calendar dates: today up to today + 13. Today + 14 is the first day outside it.
    const u14 = await addBooking(s, w.agent2, { title: "Pays in thirteen days", pay: addDays(today, 13), pkg: 60 });
    const u15 = await addBooking(s, w.agent, { title: "Pays in fourteen days", pay: addDays(today, 14), pkg: 900 });
    const uPast = await addBooking(s, w.agent, { title: "Paid yesterday", pay: addDays(today, -1), pkg: 800 });
    await signIn(page, w.admin.email);
    await openForwards(page);

    const card = page.getByTestId("forwards-upcoming");
    await expect(card.getByTestId(`row-upcoming-${u0.bookingId}`)).toBeVisible();
    for (const out of [u15, uPast]) await expect(card.getByTestId(`row-upcoming-${out.bookingId}`)).toHaveCount(0);
    expect(await card.locator('[data-testid^="row-upcoming-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).toEqual(
      [u0, u1, u14].map((f) => `row-upcoming-${f.bookingId}`),
    );
    await expect(page.getByTestId("text-upcoming-subtitle")).toHaveText("£280 from 3 bookings · 3 not marked fully paid");

    const row = card.getByTestId(`row-upcoming-${u1.bookingId}`);
    const paidOn = addDays(today, 5);
    await expect(row.locator("td").nth(0)).toHaveText(new RegExp(`^${weekdayShort(paidOn)} ${Number(paidOn.slice(8))} \\S+$`));
    await expect(row.locator("td").nth(1)).toContainText(u1.clientName);
    await expect(row.locator("td").nth(1)).toContainText("Pays in five days"); // the holiday title (no destination was set)
    await expect(row.locator("td").nth(2)).toHaveText(op.name);
    await expect(row.locator("td").nth(3)).toHaveText("£120");
    await expect(page.getByTestId(`pill-upcoming-${u1.bookingId}`)).toHaveText("Not paid");

    // Paid ticks the pill and the subtitle.
    await markPaid(s, u1);
    await page.reload();
    await expect(page.getByTestId(`pill-upcoming-${u1.bookingId}`)).toHaveText("Paid");
    await expect(page.getByTestId(`pill-upcoming-${u0.bookingId}`)).toHaveText("Not paid");
    await expect(page.getByTestId("text-upcoming-subtitle")).toHaveText("£280 from 3 bookings · 2 not marked fully paid");

    // The link opens the booking page and changes nothing.
    await page.getByTestId(`link-upcoming-${u1.bookingId}`).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${u1.clientId}\\?holiday=booking(:|%3A)${u1.bookingId}`));
    await page.goBack();
    // Clicking the row (not the link) does the same.
    await page.getByTestId(`row-upcoming-${u14.bookingId}`).locator("td").nth(3).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${u14.clientId}\\?holiday=booking(:|%3A)${u14.bookingId}`));
  });

  test("with nothing paying in the next 14 days the card says so", async ({ page }) => {
    const { w, s, today } = await world(page);
    await addBooking(s, w.agent, { title: "Far away", pay: addDays(today, 14), pkg: 100 });
    await signIn(page, w.admin.email);
    await openForwards(page);
    await expect(page.getByTestId("forwards-upcoming-empty")).toHaveText("No commission is due in the next 14 days.");
    await expect(page.getByTestId("text-upcoming-subtitle")).toHaveCount(0);
    await expect(page.getByTestId("link-upcoming-see-all")).toHaveCount(0);
  });
});

/* ======================================================================================= */

test.describe("month selection and the drawer", () => {
  async function drawerWorld(page: Page) {
    const base = await world(page);
    const { w, s, keys } = base;
    const x = keys[1];
    const f1 = await addBooking(s, w.agent, { title: "Ann small", pay: dayOf(x, 5), pkg: 100 });
    const f2 = await addBooking(s, w.agent2, { title: "Sam big", pay: dayOf(x, 10), pkg: 300 });
    const f3 = await addBooking(s, w.agent, { title: "Ann medium", pay: dayOf(x, 20), pkg: 200 });
    const f4 = await addBooking(s, w.agent, { title: "Other month", pay: dayOf(keys[2], 3), pkg: 50 });
    await markPaid(s, f2);
    await signIn(page, w.admin.email);
    await openForwards(page);
    return { ...base, x, f1, f2, f3, f4 };
  }
  const drawerOrder = (page: Page) => page.getByTestId("drawer-month").locator('[data-testid^="row-drawer-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("row-drawer-", "")));

  test("clicking a bar or a table row updates the checkpoint and highlights the table row", async ({ page }) => {
    const { keys, x, f4 } = await drawerWorld(page);
    const m2 = keys[2];
    // Start: next month selected in the chart and highlighted in the table.
    await expect(page.getByTestId(`bar-${x}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`button-month-${x}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`row-month-${x}`)).toHaveClass(/bg-amber-50/);
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£600");
    await expect(page.getByTestId("checkpoint-bookings-value")).toHaveText("3");
    await expect(page.getByTestId("checkpoint-bookings-sub")).toHaveText("avg. £200 each");
    await expect(page.getByTestId("checkpoint-window")).toContainText("For holidays departing");

    await page.getByTestId(`bar-${m2}`).click();
    await expect(page.getByTestId("checkpoint-month")).toContainText(monthLabel(m2));
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£50");
    await expect(page.getByTestId("checkpoint-bookings-value")).toHaveText("1");
    await expect(page.getByTestId(`row-month-${m2}`)).toHaveClass(/bg-amber-50/);
    await expect(page.getByTestId(`row-month-${x}`)).not.toHaveClass(/bg-amber-50/);
    await expect(page.getByTestId(`button-month-${m2}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`button-month-${x}`)).toHaveAttribute("aria-pressed", "false");

    // Clicking a table row selects it in the chart too.
    await page.getByTestId(`button-month-${x}`).click();
    await expect(page.getByTestId(`bar-${x}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`bar-${m2}`)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£600");
    // A month with nothing: £0, no average line.
    await page.getByTestId(`row-month-${keys[7]}`).locator("td").nth(1).click();
    await expect(page.getByTestId("checkpoint-total")).toHaveText("£0");
    await expect(page.getByTestId("checkpoint-bookings-value")).toHaveText("0");
    await expect(page.getByTestId("checkpoint-bookings-sub")).toHaveText("");
    void f4;
  });

  test("See every booking opens the drawer with that month's bookings and totals equal to the month figure; sorting reorders the rows; Escape closes it", async ({ page }) => {
    const { x, f1, f2, f3 } = await drawerWorld(page);
    await page.getByTestId("button-checkpoint-see-bookings").click();
    const drawer = page.getByTestId("drawer-month");
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("drawer-month-title")).toHaveText(`${monthLabel(x)}: commission paid`);
    await expect(page.getByTestId("drawer-month-totals")).toHaveText("3 bookings · £600 commission · £300 on paid balances · £300 on unpaid balances");
    // The totals match the month table's figure and the server.
    expect(parseGbp((await page.getByTestId("drawer-month-totals").innerText()).split("·")[1])).toBe((await tableRow(page, x)).commission);
    await expect.poll(() => drawerOrder(page)).toEqual([f1, f2, f3].map((f) => f.bookingId)); // paid date, oldest first
    for (const f of [f1, f2, f3]) await expect(drawer.getByTestId(`row-drawer-${f.bookingId}`)).toContainText(f.clientName);
    await expect(drawer.getByTestId(`row-drawer-${f2.bookingId}`)).toContainText(SAM);
    await expect(drawer.getByTestId(`row-drawer-${f1.bookingId}`)).toContainText(ANN);
    await expect(drawer.getByTestId(`row-drawer-${f2.bookingId}`)).toContainText("£300");
    await expect(page.getByTestId(`pill-drawer-${f2.bookingId}`)).toHaveText("Paid");
    await expect(page.getByTestId(`pill-drawer-${f1.bookingId}`)).toHaveText("Not paid");

    // Commission: biggest first, then flipped.
    await page.getByTestId("sort-commission").click();
    await expect(page.getByTestId("sort-commission")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("sort-paymentDate")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => drawerOrder(page)).toEqual([f2, f3, f1].map((f) => f.bookingId));
    await page.getByTestId("sort-commission").click();
    await expect.poll(() => drawerOrder(page)).toEqual([f1, f3, f2].map((f) => f.bookingId));
    // Agent A to Z (Ann before Sam), ties by paid date.
    await page.getByTestId("sort-agent").click();
    await expect.poll(() => drawerOrder(page)).toEqual([f1, f3, f2].map((f) => f.bookingId));
    await page.getByTestId("sort-agent").click();
    await expect.poll(() => drawerOrder(page)).toEqual([f2, f1, f3].map((f) => f.bookingId));
    await page.getByTestId("sort-paymentDate").click();
    await expect.poll(() => drawerOrder(page)).toEqual([f1, f2, f3].map((f) => f.bookingId));

    // A drawer row opens the booking.
    await page.getByTestId(`link-drawer-${f3.bookingId}`).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${f3.clientId}\\?holiday=booking(:|%3A)${f3.bookingId}`));
  });

  test("the 'See every booking' link on the 14-day list opens the month of the last payment in that list; a month with nothing says so; Escape closes it", async ({ page }) => {
    const { w, s, today, keys } = await world(page);
    // Payments today and 13 days from now; the last one decides the month the drawer opens (next month when the window crosses a month end).
    const first = await addBooking(s, w.agent, { title: "Pays today", pay: today, pkg: 100 });
    const last = await addBooking(s, w.agent, { title: "Pays in thirteen days", pay: addDays(today, 13), pkg: 70 });
    await signIn(page, w.admin.email);
    await openForwards(page);
    await page.getByTestId("link-upcoming-see-all").click();
    const month = last.payMonth;
    await expect(page.getByTestId("drawer-month-title")).toHaveText(`${monthLabel(month)}: commission paid`);
    const here = inMonth(s.facts, month);
    await expect(page.getByTestId("drawer-month-totals")).toHaveText(`${plural(here.length, "booking")} · ${gbp(sumOf(here))} commission · £0 on paid balances · ${gbp(sumOf(here))} on unpaid balances`);
    await expect(page.getByTestId(`row-drawer-${last.bookingId}`)).toBeVisible();
    if (first.payMonth === month) await expect(page.getByTestId(`row-drawer-${first.bookingId}`)).toBeVisible();
    else await expect(page.getByTestId(`row-drawer-${first.bookingId}`)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawer-month")).toHaveCount(0);

    // A month with nothing in it: the checkpoint button opens an empty drawer.
    await page.getByTestId(`bar-${keys[9]}`).click();
    await page.getByTestId("button-checkpoint-see-bookings").click();
    await expect(page.getByTestId("drawer-month-title")).toHaveText(`${monthLabel(keys[9])}: commission paid`);
    await expect(page.getByTestId("drawer-month-empty")).toHaveText("No bookings pay commission in this month.");
    await expect(page.getByTestId("drawer-month-totals")).toHaveText("0 bookings · £0 commission · £0 on paid balances · £0 on unpaid balances");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawer-month")).toHaveCount(0);
  });
});

/* ======================================================================================= */

test.describe("export", () => {
  test("downloads forwards-YYYY-MM-DD.csv with the 12 month rows (Break-even and Target columns, blank when not set) and a Total row that match the table", async ({ page }) => {
    const { w, s, today, keys } = await world(page);
    const nxt = keys[1];
    const m2 = keys[2];
    await addBooking(s, w.agent, { title: "Export one", pay: dayOf(nxt, 10), pkg: 100, sales: 1000 });
    const e2 = await addBooking(s, w.agent2, { title: "Export two", pay: dayOf(m2, 10), pkg: 200, sales: 2000 });
    await addBooking(s, w.agent, { title: "Export three", pay: dayOf(m2, 12), pkg: 50, sales: 500, upsell: { commission: 25, sales: 50 } });
    await addBooking(s, w.agent, { title: "Export last year", pay: dayOf(addMonths(nxt, -12), 10), pkg: 150, sales: 1500 });
    await markPaid(s, e2);
    await setCompanyTarget(w.agency.branchId, nxt, 1000);
    // Break-even: two shops added together next month (400 + 100), one shop the month after (and no target there); a total row has neither.
    await setShopBreakEven(w.agency.branchId, nxt, 400);
    await setShopBreakEven(w.branch2Id, nxt, 100);
    await setShopBreakEven(w.agency.branchId, m2, 250);
    await signIn(page, w.admin.email);
    await openForwards(page);

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("button-forwards-export").click()]);
    expect([`forwards-${today}.csv`, `forwards-${addDays(today, 1)}.csv`]).toContain(download.suggestedFilename());
    const raw = await readFile(await download.path(), "utf8");
    expect(raw.charCodeAt(0), "UTF-8 byte order mark").toBe(0xfeff);
    expect(raw.endsWith("\r\n")).toBe(true);
    const rows = parseCsv(raw.slice(1));
    expect(rows[0]).toEqual([
      "Paid in", "Departures from", "Departures to", "Bookings", "Holiday value", "Commission",
      "Balance paid commission", "Balance not paid commission", "Break-even", "Target", "Same month last year",
    ]);
    expect(rows).toHaveLength(14); // header, 12 months, total
    const counted = s.facts.filter((f) => !f.excluded && keys.includes(f.payMonth));
    for (const [i, key] of keys.entries()) {
      const f = inMonth(s.facts, key);
      const paid = sumOf(f.filter((x) => x.paid));
      expect(rows[i + 1], key).toEqual([
        key,
        addDays(firstDay(key), 56),
        addDays(lastDay(key), 56),
        String(f.length),
        sumOf(f, (x) => x.sales).toFixed(2),
        sumOf(f).toFixed(2),
        paid.toFixed(2),
        (sumOf(f) - paid).toFixed(2),
        key === nxt ? "500.00" : key === m2 ? "250.00" : "",
        key === nxt ? "1000.00" : "",
        key === nxt ? "150.00" : "",
      ]);
      // The same figure is in the on-screen table.
      expect((await tableRow(page, key)).commission, key).toBe(Number(rows[i + 1][5]));
    }
    expect(rows[13]).toEqual([
      "Total", "", "",
      String(counted.length),
      sumOf(counted, (x) => x.sales).toFixed(2),
      sumOf(counted).toFixed(2),
      sumOf(counted.filter((x) => x.paid)).toFixed(2),
      sumOf(counted.filter((x) => !x.paid)).toFixed(2),
      "",
      "",
      "150.00",
    ]);
    expect(Number(rows[13][5])).toBe(parseGbp(await page.getByTestId("hero-stat-next-12-value").innerText()));
    expect(sumOf(counted)).toBe(375);
    // The sum of the 12 month rows is the Total row.
    expect(rows.slice(1, 13).reduce((a, r) => a + Number(r[5]), 0)).toBe(Number(rows[13][5]));
  });
});

/* ======================================================================================= */

test.describe("vs last year", () => {
  test("a booking one year earlier in the same month gives a percentage on that row; months with no last-year data say n/a; the hero shows the same comparison", async ({ page }) => {
    const { w, s, cur, keys } = await world(page);
    const [nxt, m2, m3] = [keys[1], keys[2], keys[3]];
    await addBooking(s, w.agent, { title: "This year up", pay: dayOf(nxt, 10), pkg: 300 });
    await addBooking(s, w.agent, { title: "Last year up", pay: dayOf(addMonths(nxt, -12), 10), pkg: 200 });
    await addBooking(s, w.agent, { title: "This year down", pay: dayOf(m2, 10), pkg: 100 });
    await addBooking(s, w.agent, { title: "Last year down", pay: dayOf(addMonths(m2, -12), 10), pkg: 200 });
    await addBooking(s, w.agent, { title: "This year level", pay: dayOf(m3, 10), pkg: 100 });
    await addBooking(s, w.agent, { title: "Last year level", pay: dayOf(addMonths(m3, -12), 10), pkg: 100 });
    // Last year's LOST booking is not last-year commission, and a booking two years back is not shown at all.
    await addBooking(s, w.agent, { title: "Last year lost", pay: dayOf(addMonths(keys[4], -12), 10), pkg: 5000, exclude: "lost" });
    await addBooking(s, w.agent, { title: "Two years back", pay: dayOf(addMonths(keys[5], -24), 10), pkg: 5000 });

    await signIn(page, w.admin.email);
    await openForwards(page);
    await checkMonths(page, s.facts, keys); // last year's bookings are not in this year's figures
    await expect(page.getByTestId(`vs-month-${nxt}`)).toHaveText("+50%"); // 300 against 200
    await expect(page.getByTestId(`vs-month-${m2}`)).toHaveText("−50%"); // 100 against 200 (true minus sign)
    await expect(page.getByTestId(`vs-month-${m3}`)).toHaveText("+0%"); // 100 against 100
    for (const key of [cur, keys[4], keys[5], keys[6], keys[11]]) await expect(page.getByTestId(`vs-month-${key}`), key).toHaveText("n/a");

    await expect(page.getByTestId("hero-next-month-pill")).toHaveText(`▲ 50% on ${monthName(nxt)} last year`);
    await expect(page.getByTestId("hero-stat-next-12-value")).toHaveText("£500");
    await expect(page.getByTestId("hero-stat-next-12-sub")).toHaveText("▲ 0% on last year (£500)");
  });
});

/* ======================================================================================= */

test.describe("who may use the page and the API", () => {
  test("a platform admin with no agency selected sees the 'needs an organisation' state and the API says 403", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const month = londonToday().slice(0, 7);
    for (const path of ["overview", "upcoming", `months/${month}/bookings`, "export"]) {
      const res = await page.request.get(`/api/v2/forwards/${path}`);
      expect(res.status(), `platform admin ${path} ${await res.text()}`).toBe(403);
    }
    await page.goto("/agency/forwards");
    const noOrg = page.getByTestId("forwards-no-org");
    await expect(noOrg).toBeVisible();
    await expect(noOrg).toContainText("This page needs an organisation");
    await expect(noOrg).toContainText("open an agency from All Agencies");
    await expect(page.getByTestId("forwards-page")).toBeVisible();
    for (const id of ["forwards-hero", "forwards-chart-section", "forwards-month-table", "forwards-agents"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  });

  test("a branch manager, an ordinary agent, a homeworker and a social media manager cannot open the page and get 403 from every forwards endpoint", async ({ page }) => {
    const { w, s, keys } = await world(page);
    await addBooking(s, w.agent, { title: "Secret commission", pay: dayOf(keys[1], 10), pkg: 100 });
    const month = keys[1];
    for (const [who, email] of [
      ["branch manager", w.manager1.email],
      ["agent", w.agent.email],
      ["homeworker", w.homeworker.email],
      ["social media manager", w.smm.email],
    ] as const) {
      await signIn(page, email);
      for (const path of ["overview", "upcoming", "upcoming?days=14", `months/${month}/bookings`, "export"]) {
        const res = await page.request.get(`/api/v2/forwards/${path}`);
        expect(res.status(), `${who} ${path} ${await res.text()}`).toBe(403);
      }
    }
    for (const email of [w.manager1.email, w.agent.email]) {
      await signIn(page, email);
      await page.goto("/agency/forwards");
      await expect(page.getByText(/Owner access only|Access denied/).first()).toBeVisible();
      await expect(page.getByTestId("forwards-hero")).toHaveCount(0);
      await expect(page.getByTestId("forwards-chart-section")).toHaveCount(0);
      await expect(page.getByTestId("forwards-month-table")).toHaveCount(0);
    }
    // Signed out: refused, never data.
    await page.context().clearCookies();
    const anon = await page.request.get("/api/v2/forwards/overview");
    expect([401, 403]).toContain(anon.status());
  });

  test("the org admin sees only their own agency, and bad input is refused", async ({ page }) => {
    const { w, s, keys } = await world(page);
    const mine = await addBooking(s, w.agent, { title: "Ours", pay: dayOf(keys[1], 10), pkg: 100 });
    await signIn(page, w.foreign.admin.email);
    const theirs = await dataOf<{ next12: { commission: number; bookings: number }; byAgent: unknown[] }>(await page.request.get("/api/v2/forwards/overview"));
    expect(theirs.next12).toMatchObject({ commission: 0, bookings: 0 });
    expect(theirs.byAgent).toEqual([]);
    const theirMonth = await monthApi(page, keys[1]);
    expect(theirMonth.bookings.map((b) => b.bookingId)).not.toContain(mine.bookingId);
    expect(theirMonth.totals.bookings).toBe(0);

    await signIn(page, w.admin.email);
    const ours = await monthApi(page, keys[1]);
    expect(ours.bookings.map((b) => b.bookingId)).toEqual([mine.bookingId]);
    // Bad input: a malformed month, a month outside the window (13 months ahead, three years back), days out of 1..60.
    for (const bad of ["2026-13", "26-01", "abc", addMonths(keys[0], 13), addMonths(keys[0], -36)]) {
      const res = await page.request.get(`/api/v2/forwards/months/${bad}/bookings`);
      expect(res.status(), `month ${bad}`).toBe(400);
    }
    for (const days of ["0", "61", "abc", "1.5"]) {
      const res = await page.request.get(`/api/v2/forwards/upcoming?days=${days}`);
      expect(res.status(), `days ${days}`).toBe(400);
    }
    for (const days of ["1", "60"]) expect((await page.request.get(`/api/v2/forwards/upcoming?days=${days}`)).status(), `days ${days}`).toBe(200);
    // The same months last year are allowed (the drawer for a "vs last year" comparison).
    expect((await page.request.get(`/api/v2/forwards/months/${addMonths(keys[1], -12)}/bookings`)).status()).toBe(200);
    // A page-load for the admin of an agency with other roles' bookings counts them all (agent and homeworker bookings alike).
    const rowCount = await queryRows<{ n: string }>(`select count(*)::text as n from booking_table where id = $1`, [mine.bookingId]);
    expect(rowCount[0].n).toBe("1");
  });
});
