/**
 * The "money first" admin dashboard (/agency/overview, org admin).
 *
 * Covered: the page order and that the replaced and removed older cards are gone; header (greeting, London date, branch picker, Export,
 * Add booking); the profit tiles and target card against hand-added seeded money (booking + line-item + upsell commission,
 * UK day / week / month windows, average per booking including upsells); Team sales (metrics, views, shop picker, target
 * text, sorting, no "Other / unassigned" row but a true total, the Export CSV including the spreadsheet-formula guard and the
 * "to go" rule); Profit by month; Next departures (the six closest to travel, the three checks, the one action per row, the
 * link to the full list); Balances to collect (only bookings inside their final-balance window, no pound amounts) and the
 * alert strip; Team activity (counts, conversion, sorting, period switch, notes); the branch picker; and who may ask.
 *
 * Not covered here (see docs/e2e-test-coverage.md): bank holidays in working days (working days are Monday to Saturday), clock-change
 * edge days, a very large team's export, a 16 week operator (the unit and integration tests pin the 14 / 16 week rule).
 */
import { readFile } from "node:fs/promises";
import { ukAddDays, ukDateString, ukStartOfDay, ukStartOfMonth } from "../../server/v2/utils/london-dates";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { boardWorld } from "../helpers/pipeline";
import { enquiryDeal, quoteDeal } from "../helpers/pipeline";
import { sharedWorld } from "../helpers/shared-world";
import { chooseOption } from "../helpers/ui";
import { queryRows, seedAgency, seedDealsAgency } from "../helpers/seed";
import { apiCreateTask, seedBooking, workWorld, type Person, type WorkWorld } from "../helpers/work";
import {
  HOUR,
  gbp,
  gbp2,
  longDateText,
  monthName,
  pctOfTarget,
  parseCsv,
  seedMoneyWorld,
  sumFacts,
  weekdayName,
  workingDaysLeftInMonth,
  windowsFor,
  type MoneyWorld,
  type Totals,
  linkOperatorToBooking,
} from "../helpers/admin-money";
import type { Page } from "@playwright/test";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const londonToday = () => ukDateString(new Date());
const addDays = (ymd: string, n: number) => ukDateString(ukAddDays(new Date(`${ymd}T12:00:00Z`), n));

async function openOverview(page: Page): Promise<void> {
  await page.goto("/agency/overview");
  await expect(page.getByTestId("section-profit-target")).toBeVisible();
}

async function pageTop(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
}

/** The team-sales / activity table rows' test ids, in the order shown. */
async function rowIds(page: Page, cardTestId: string, prefix: string): Promise<string[]> {
  return page.getByTestId(cardTestId).locator(`[data-testid^="${prefix}"]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
}

/* --------------------------- shared people + figures --------------------------- */

interface Figures {
  today: Totals;
  week: Totals;
  month: Totals;
}

function figuresOf(m: MoneyWorld, owner: string | null | undefined, now = new Date()): Figures {
  const w = windowsFor(now);
  return { today: sumFacts(m.facts, w.today, owner), week: sumFacts(m.facts, w.week, owner), month: sumFacts(m.facts, w.month, owner) };
}

function avgText(month: Totals): string {
  return month.bookings > 0 ? gbp2(month.profit / month.bookings) : "–";
}

/* ======================================================================================= */

test.describe("page layout", () => {

  test("the header greets the admin by first name with the London date, offers Export and Add booking, and hides the branch picker for a one-shop agency", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    const hourNow = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    const word = (h: number) => (h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
    const before = hourNow();
    const dateBefore = longDateText(londonToday());
    await openOverview(page);
    const after = hourNow();
    const title = await page.getByTestId("text-admin-dashboard-title").innerText();
    expect([`${word(before)}, Olive`, `${word(after)}, Olive`]).toContain(title);
    const subline = await page.getByTestId("text-admin-dashboard-subline").innerText();
    expect([dateBefore, longDateText(londonToday())]).toContain(subline);
    await expect(page.getByTestId("select-admin-dashboard-branch")).toHaveCount(0);
    await expect(page.getByTestId("button-admin-export")).toBeVisible();
    // Nothing yet: the empty states say so rather than showing a spinner.
    await expect(page.getByTestId("text-departures-empty")).toHaveText("No upcoming departures.");
    await expect(page.getByTestId("link-departures-list")).toHaveAttribute("href", "/agency/departures");
    await expect(page.getByTestId("link-admin-add-booking")).toHaveAttribute("href", "/pipeline");
    await page.getByTestId("link-admin-add-booking").click();
    await expect(page).toHaveURL(/\/pipeline$/);
  });
});

/* ======================================================================================= */

test.describe("profit tiles and target", () => {

  test("with no target set the card says so and links to Set a target; Profit by month shows the booking month and no dashed line", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const todayAt = new Date(ukStartOfDay(new Date()).getTime() + 2 * HOUR);
    await seedBooking(page.request, { agency, userId: agency.agentId, clientId: client.id, clientSurname: "" }, { title: "Solo today", packageCommission: 240, createdAt: todayAt });
    await signIn(page, agency.adminEmail);
    await openOverview(page);
    await expect(page.getByTestId("tile-profit-today-value")).toHaveText("£240");
    await expect(page.getByTestId("target-ring")).toHaveAttribute("aria-label", "No target set");
    await expect(page.getByTestId("target-ring")).toContainText("No target");
    await expect(page.getByTestId("text-target-made")).toHaveText("£240");
    await expect(page.getByTestId("text-target-remaining")).toHaveText("£0");
    await expect(page.getByTestId("text-target-sentence")).toContainText("No target is set for this month.");
    const link = page.getByTestId("link-target-set");
    await expect(link).toHaveText("Set a target");
    await expect(link).toHaveAttribute("href", "/agency/targets");
    // The team table offers a per-person link and the trend footnote has no dashed line.
    await expect(page.getByTestId(`row-team-sales-${agency.agentId}`)).toContainText("No target set");
    const key = londonToday().slice(0, 7);
    await expect(page.getByTestId(`bar-profit-${key}`)).toContainText("£240");
    await expect(page.getByTestId("text-profit-trend-footnote")).toHaveText("No target set, so there is no dashed line. Scale to £288.");
    await link.click();
    await expect(page).toHaveURL(/\/agency\/targets$/);
  });

});

/* ======================================================================================= */

/* ======================================================================================= */

interface DepWorld {
  w: WorkWorld;
  make: (title: string, daysAhead: number | string, as?: Person) => Promise<{ bookingId: string; clientId: string; name: string }>;
}

async function depWorld(page: Page): Promise<DepWorld> {
  const w = await workWorld(page);
  const make: DepWorld["make"] = async (title, daysAhead, as = w.agent) => {
    await signIn(page, as.email);
    const c = await apiCreateClient(page.request);
    const travelDate = typeof daysAhead === "number" ? addDays(londonToday(), daysAhead) : daysAhead;
    const b = await seedBooking(page.request, { agency: w.agency, userId: as.id, clientId: c.id, clientSurname: "" }, { title, packageCommission: 100, createdAt: new Date(), travelDate });
    return { bookingId: b.bookingId, clientId: c.id, name: `Cora ${c.surename}` };
  };
  return { w, make };
}

const tick = async (page: Page, bookingId: string, key: string, value = true) =>
  expect((await page.request.patch(`/api/v2/departures/${bookingId}/checks`, { data: { key, value } })).status()).toBe(200);

test.describe("departures", () => {
  test("lists the six departures closest to travel (any distance ahead, soonest first) with Paid / Tickets / Passports cells and one action per row, in the order paid, passport, tickets; the action only opens the booking", async ({ page }) => {
    const { w, make } = await depWorld(page);
    const dA = await make("Nothing ticked", 3);
    const dB = await make("Paid only", 5);
    const dC = await make("Paid and passport", 6);
    const dD = await make("All ticked", 7);
    const dEdge = await make("Day fourteen", 14);
    const dSixth = await make("Twenty days out", 20);
    const d7th = await make("Thirty days out", 30);
    const dFar = await make("Ninety days out", 90);
    const past = await make("Left yesterday", -1);
    await signIn(page, w.admin.email);
    await tick(page, dB.bookingId, "fullyPaid");
    await tick(page, dC.bookingId, "fullyPaid");
    await tick(page, dC.bookingId, "passportInfo");
    for (const key of ["fullyPaid", "passportInfo", "ticketsInHouse"]) await tick(page, dD.bookingId, key);
    await openOverview(page);

    const card = page.getByTestId("card-departures");
    await expect(card.getByTestId(`row-departure-${dA.bookingId}`)).toBeVisible();
    // Six rows, soonest first: the 14-day window is gone, so the 20-day trip is in; the 7th, the 90-day one and yesterday's are not.
    const listed = [dA, dB, dC, dD, dEdge, dSixth];
    await expect.poll(() => rowIds(page, "card-departures", "row-departure-")).toEqual(listed.map((d) => `row-departure-${d.bookingId}`));
    for (const out of [d7th, dFar, past]) await expect(card.getByTestId(`row-departure-${out.bookingId}`)).toHaveCount(0);
    await expect(card.getByRole("heading", { name: "Next departures" })).toBeVisible();
    await expect(card).not.toContainText("14 days");
    await expect(card).toContainText("Closest to departure · 6 trips · 5 need something");
    // The link opens the full departures list.
    await expect(card.getByTestId("link-departures-list")).toHaveAttribute("href", "/agency/departures");

    const cells = (id: string) => card.getByTestId(`row-departure-${id}`).locator("td");
    const done = (id: string, n: number) => cells(id).nth(n).getByLabel("Done");
    const button = (id: string) => card.getByTestId(`button-departure-action-${id}`);

    // Nothing ticked: three outstanding cells and "Chase balance".
    await expect(cells(dA.bookingId).nth(1)).toContainText(dA.name);
    await expect(cells(dA.bookingId).nth(2)).toHaveText("Not paid");
    await expect(cells(dA.bookingId).nth(3)).toHaveText("Not in");
    await expect(cells(dA.bookingId).nth(4)).toHaveText("Missing");
    await expect(button(dA.bookingId)).toHaveText("Chase balance");
    const departs = addDays(londonToday(), 3);
    await expect(cells(dA.bookingId).nth(0)).toContainText(`${Number(departs.slice(8))} ${monthName(departs).slice(0, 3)}`);

    // Paid ticked: next outstanding is the passport.
    await expect(done(dB.bookingId, 2)).toBeVisible();
    await expect(cells(dB.bookingId).nth(3)).toHaveText("Not in");
    await expect(cells(dB.bookingId).nth(4)).toHaveText("Missing");
    await expect(button(dB.bookingId)).toHaveText("Request passport");
    // Paid and passport: only the tickets are left.
    await expect(done(dC.bookingId, 4)).toBeVisible();
    await expect(button(dC.bookingId)).toHaveText("Chase operator");
    // Everything ticked: all three done and no action.
    for (const n of [2, 3, 4]) await expect(done(dD.bookingId, n)).toBeVisible();
    await expect(button(dD.bookingId)).toHaveCount(0);

    // The action opens that booking's page and changes nothing.
    await button(dA.bookingId).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${dA.clientId}\\?holiday=booking(:|%3A)${dA.bookingId}`));
    const rows = await dataOf<{ rows: { bookingId: string; checks: { fullyPaid: boolean; passportInfo: boolean; ticketsInHouse: boolean } }[] }>(await page.request.get("/api/v2/departures"));
    const after = rows.rows.find((r) => r.bookingId === dA.bookingId);
    expect(after?.checks).toMatchObject({ fullyPaid: false, passportInfo: false, ticketsInHouse: false });
    // The list endpoint caps at the asked number of rows, soonest first, and still leaves yesterday out.
    const six = await dataOf<{ rows: { bookingId: string }[] }>(await page.request.get("/api/v2/departures?limit=6"));
    expect(six.rows.map((r) => r.bookingId)).toEqual(listed.map((d) => d.bookingId));
  });

  test("ticking Fully paid on the departures balances list turns the dashboard's Paid cell to done and the button to Request passport; the list link opens the departures list", async ({ page }) => {
    const { w, make } = await depWorld(page);
    const dA = await make("Will be paid", 3);
    await signIn(page, w.admin.email);
    await openOverview(page);
    const card = page.getByTestId("card-departures");
    const row = card.getByTestId(`row-departure-${dA.bookingId}`);
    await expect(row.locator("td").nth(2)).toHaveText("Not paid");
    await expect(card.getByTestId(`button-departure-action-${dA.bookingId}`)).toHaveText("Chase balance");

    await page.getByTestId("button-balances-chase").click();
    await expect(page).toHaveURL(/\/agency\/departures\/balances$/);
    const saved = page.waitForResponse((r) => r.url().includes(`/api/v2/departures/${dA.bookingId}/checks`) && r.request().method() === "PATCH");
    await page.getByTestId(`tick-fullyPaid-${dA.bookingId}`).click();
    expect((await saved).status()).toBe(200);

    await openOverview(page);
    await expect(card.getByTestId(`row-departure-${dA.bookingId}`).locator("td").nth(2).getByLabel("Done")).toBeVisible();
    await expect(card.getByTestId(`row-departure-${dA.bookingId}`).locator("td").nth(3)).toHaveText("Not in");
    await expect(card.getByTestId(`button-departure-action-${dA.bookingId}`)).toHaveText("Request passport");
    await card.getByTestId("link-departures-list").click();
    await expect(page).toHaveURL(/\/agency\/departures$/);
  });
});

/* ======================================================================================= */

test.describe("balances and the alert strip", () => {
  test("Balances to collect counts only bookings inside their final-balance window, by departure bucket, moves when a booking is paid, and shows no pound amounts; the alert tiles read the same due set", { tag: "@smoke" }, async ({ page }) => {
    const { w, make } = await depWorld(page);
    const today = londonToday();
    const monthLast = (() => {
      const [y, mo] = today.split("-").map(Number);
      return `${today.slice(0, 8)}${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
    })();
    const daysToMonthEnd = Math.round((Date.parse(`${monthLast}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    const laterThisMonthPossible = daysToMonthEnd >= 15;
    test.info().annotations.push({ type: "note", description: laterThisMonthPossible ? "later-this-month bucket seeded" : `later-this-month bucket skipped: ${daysToMonthEnd} days to month end` });

    const within7 = await make("Inside 7 days", 3);
    const mid = await make("Eight to fourteen", 10);
    const later = laterThisMonthPossible ? await make("Later this month", monthLast) : null;
    const after = await make("After this month", addDays(today, 45));
    // 15 weeks (105 days) away: past the 14 week default, so its final-balance date has not arrived yet. It is in
    // neither Balances to collect nor the alert tiles (both read the due set); the list page shows it as "Due <date>".
    const early = await make("Not due yet", addDays(today, 105));
    const laterCount = later ? 1 : 0;
    const total = 3 + laterCount;

    await signIn(page, w.admin.email);
    await openOverview(page);
    const balances = page.getByTestId("card-balances");
    const countIn = (key: string) => balances.getByTestId(`row-balance-${key}`).locator("b").last();
    await expect(countIn("within7Days")).toHaveText("1");
    await expect(countIn("days8to14")).toHaveText("1");
    await expect(countIn("laterThisMonth")).toHaveText(String(laterCount));
    await expect(countIn("afterThisMonth")).toHaveText("1");
    await expect(balances).toContainText(`${plural(total, "booking")} past their final balance date, not marked fully paid`);
    await expect(balances.getByTestId("row-balance-afterThisMonth").locator("b").last(), "the 15 week trip is not due yet").toHaveText("1");
    await expect(balances.getByTestId("row-balance-within7Days")).toContainText("Leaving in the next 7 days");
    await expect(balances.getByTestId("row-balance-afterThisMonth")).toContainText(`Leaving after ${monthName(today)}`);
    await expect(balances.getByTestId("button-balances-chase")).toHaveText("Chase the 1 leaving in the next 7 days");

    // The alert strip: not paid soon / not paid / departing in 14 days / missing before travel.
    const alert = (k: string) => page.getByTestId(`alert-${k}`);
    await expect(alert("not-paid-soon")).toContainText("Not paid, leaving in 7 days");
    await expect(alert("not-paid-soon")).toContainText("1 booking");
    await expect(alert("not-paid")).toContainText("Balance due, not paid");
    await expect(alert("not-paid")).toContainText(plural(total, "booking"));
    await expect(alert("departing")).toContainText("Departing in 14 days");
    await expect(alert("departing")).toContainText("2 trips");
    await expect(alert("departing")).toContainText("4 travellers"); // two adults on each of the two trips
    await expect(alert("missing")).toContainText("Missing before travel");
    await expect(alert("missing")).toContainText("6 items"); // per trip: balance, tickets, passport
    await expect(alert("missing")).toContainText("2 passports, 2 ticket sets, 2 balances");
    await expect(alert("not-paid-soon")).toHaveAttribute("href", "/agency/departures/balances");
    await expect(alert("not-paid")).toHaveAttribute("href", "/agency/departures/balances");
    await expect(alert("departing")).toHaveAttribute("href", "/agency/departures");
    await expect(alert("missing")).toHaveAttribute("href", "/agency/departures");

    // No pound amounts for balances anywhere in these places.
    for (const text of [await balances.innerText(), await alert("not-paid-soon").innerText(), await alert("not-paid").innerText()]) expect(text).not.toContain("£");
    expect(await page.getByTestId("section-alert-strip").innerText()).not.toContain("£");

    // Marking the 3-day trip fully paid empties the 7-day bucket and changes the button.
    await tick(page, within7.bookingId, "fullyPaid");
    await page.reload();
    await expect(countIn("within7Days")).toHaveText("0");
    await expect(countIn("days8to14")).toHaveText("1");
    await expect(balances).toContainText(`${plural(total - 1, "booking")} past their final balance date, not marked fully paid`);
    await expect(alert("not-paid-soon")).toContainText("0 bookings");
    await expect(alert("not-paid")).toContainText(plural(total - 1, "booking"));
    await expect(alert("missing")).toContainText("5 items");
    await expect(balances.getByTestId("button-balances-chase")).toHaveText("Open balances list");
    // Paying a booking that leaves after this month changes only its own bucket.
    await tick(page, after.bookingId, "fullyPaid");
    await page.reload();
    await expect(countIn("afterThisMonth")).toHaveText("0");
    await expect(countIn("days8to14")).toHaveText("1");
    void mid;

    await balances.getByTestId("button-balances-chase").click();
    await expect(page).toHaveURL(/\/agency\/departures\/balances$/);
    // The list shows every upcoming unpaid booking (the 15 week one too), balance due now first, then soonest departure.
    const finalDay = addDays(today, 7); // 105 days out minus 14 weeks
    const expectedOrder = [mid, ...(later ? [later] : []), early].map((d) => `row-balance-${d.bookingId}`);
    await expect(page.getByTestId(`row-balance-${mid.bookingId}`)).toBeVisible(); // the list page, not the overview card, is on screen
    expect(await rowIds(page, "card-balances", "row-balance-")).toEqual(expectedOrder);
    await expect(page.getByTestId(`badge-due-${mid.bookingId}`)).toHaveText("Balance due");
    await expect(page.getByTestId(`badge-due-${early.bookingId}`)).toHaveText(`Due ${Number(finalDay.slice(8))} ${monthName(finalDay).slice(0, 3)}`);
    await expect(page.getByTestId("text-balances-status")).toHaveText(
      `${4 + laterCount} bookings · 2 fully paid · ${2 + laterCount} still to pay: ${1 + laterCount} balance due now, 1 not due yet`,
    );
    expect(await page.getByTestId("card-balances").innerText()).not.toContain("£");
  });
});

test.describe("balances by operator weeks", () => {
  test("a 16 week operator's booking reaches Balances to collect earlier than a 14 week operator's (and an operator-less one uses 14)", { tag: "@smoke" }, async ({ page }) => {
    const { w, make } = await depWorld(page);
    const today = londonToday();
    const org = w.agency.orgId;
    // Final-balance date = travel date minus the operator's weeks; due once that date is today or past.
    const sixteenAt105 = await make("16 weeks, 105 days out", 105); // due 7 days ago
    const fourteenAt105 = await make("14 weeks, 105 days out", 105); // due in 7 days: not yet
    const noOperatorAt105 = await make("No operator, 105 days out", 105); // default 14: not yet
    const fourteenAt98 = await make("14 weeks, 98 days out", 98); // due today: counts
    const sixteenAt113 = await make("16 weeks, 113 days out", 113); // due in 1 day: not yet
    await linkOperatorToBooking(org, sixteenAt105.bookingId, 16, "Sixteen A");
    await linkOperatorToBooking(org, fourteenAt105.bookingId, 14, "Fourteen A");
    await linkOperatorToBooking(org, fourteenAt98.bookingId, 14, "Fourteen B");
    await linkOperatorToBooking(org, sixteenAt113.bookingId, 16, "Sixteen B");
    void noOperatorAt105;

    await signIn(page, w.admin.email);
    await openOverview(page);
    const balances = page.getByTestId("card-balances");
    // Both counted bookings leave after this month (98 and 105 days out).
    await expect(balances.getByTestId("row-balance-afterThisMonth").locator("b").last()).toHaveText("2");
    await expect(balances).toContainText("2 bookings past their final balance date, not marked fully paid");
    await expect(balances.getByTestId("row-balance-within7Days").locator("b").last()).toHaveText("0");
    // The alert tiles read the same due set: nothing leaves in 7 days, and the two due bookings are the "Balance due, not paid" count.
    await expect(page.getByTestId("alert-not-paid-soon")).toContainText("0 bookings");
    await expect(page.getByTestId("alert-not-paid")).toContainText("Balance due, not paid");
    await expect(page.getByTestId("alert-not-paid")).toContainText("2 bookings");

    // The list page: due now first (98 days, then 105), then the not-due ones, each with its final-balance date.
    await balances.getByTestId("button-balances-chase").click();
    await expect(page).toHaveURL(/\/agency\/departures\/balances$/);
    await expect(page.getByTestId(`row-balance-${fourteenAt98.bookingId}`)).toBeVisible(); // the list page, not the overview card, is on screen
    const order = await rowIds(page, "card-balances", "row-balance-");
    expect(order.slice(0, 2)).toEqual([fourteenAt98, sixteenAt105].map((d) => `row-balance-${d.bookingId}`));
    expect(order.at(-1)).toBe(`row-balance-${sixteenAt113.bookingId}`);
    for (const d of [fourteenAt98, sixteenAt105]) await expect(page.getByTestId(`badge-due-${d.bookingId}`)).toHaveText("Balance due");
    const dueDate = (n: number) => { const k = addDays(today, n); return `Due ${Number(k.slice(8))} ${monthName(k).slice(0, 3)}`; };
    await expect(page.getByTestId(`badge-due-${fourteenAt105.bookingId}`)).toHaveText(dueDate(7));
    await expect(page.getByTestId(`badge-due-${sixteenAt113.bookingId}`)).toHaveText(dueDate(1));
    await expect(page.getByTestId("text-balances-status")).toHaveText("5 bookings · 0 fully paid · 5 still to pay: 2 balance due now, 3 not due yet");
    await openOverview(page);

    // Pay the 16 week booking: only the 14 week one due today is left, so the 16 week one really was in the count.
    expect((await page.request.patch(`/api/v2/departures/${sixteenAt105.bookingId}/checks`, { data: { key: "fullyPaid", value: true } })).status()).toBe(200);
    await page.reload();
    await expect(balances.getByTestId("row-balance-afterThisMonth").locator("b").last()).toHaveText("1");
  });
});

/* ======================================================================================= */

test.describe("team activity", () => {
  interface Ev {
    owner: string;
    at: Date;
    kind: "enquiries" | "quotesSent" | "followUpsDone" | "bookings";
  }

  async function seedActivity(page: Page, w: WorkWorld) {
    const now = new Date();
    const t0 = ukStartOfDay(now);
    const monthStart = ukStartOfMonth(now);
    const todayAt = new Date(t0.getTime() + 6 * HOUR);
    const monthAt = new Date(monthStart.getTime() + 6 * HOUR);
    const monthAt2 = new Date(monthStart.getTime() + 7 * HOUR);
    const events: Ev[] = [];

    async function work(who: Person, plan: { enq: Date[]; quotes: Date[]; tasks: Date[]; bookings: Date[] }) {
      await signIn(page, who.email);
      const client = await apiCreateClient(page.request);
      const bw = { agency: w.agency, userId: who.id, clientId: client.id, clientSurname: client.surename };
      for (const at of plan.enq) {
        const d = await enquiryDeal(page.request, bw);
        await queryRows(`update enquiry_table set date_created = $2::timestamptz where id = $1`, [d.entityId, at.toISOString()]);
        events.push({ owner: who.id, at, kind: "enquiries" });
      }
      for (const at of plan.quotes) {
        const d = await quoteDeal(page.request, bw);
        await queryRows(`update quote_table set quote_sent_at = $2::timestamptz where id = $1`, [d.entityId, at.toISOString()]);
        events.push({ owner: who.id, at, kind: "quotesSent" });
      }
      for (const at of plan.tasks) {
        const t = await apiCreateTask(page.request, { title: "Chase", userId: who.id });
        await queryRows(`update tasks set completed = true, completed_at = ($2::timestamptz at time zone 'UTC') where id = $1`, [t.id, at.toISOString()]);
        events.push({ owner: who.id, at, kind: "followUpsDone" });
      }
      for (const at of plan.bookings) {
        await seedBooking(page.request, bw, { title: "Activity booking", packageCommission: 100, createdAt: at });
        events.push({ owner: who.id, at, kind: "bookings" });
      }
    }

    await work(w.agent, { enq: [todayAt, todayAt, monthAt], quotes: [todayAt, todayAt, monthAt, monthAt2], tasks: [todayAt, todayAt, todayAt, monthAt, monthAt2], bookings: [todayAt, monthAt] });
    await work(w.agent2, { enq: [todayAt], quotes: [todayAt, monthAt, monthAt2], tasks: [todayAt, todayAt], bookings: [todayAt] });
    await work(w.agentB, { enq: [todayAt, todayAt, todayAt, todayAt], quotes: [], tasks: [], bookings: [] });
    // Another agency's activity must never appear.
    const foreign = await boardWorld(page);
    await enquiryDeal(page.request, foreign);
    return events;
  }

  const people = (w: WorkWorld) => [
    { id: w.agent.id, name: "Ann Agent" },
    { id: w.agentB.id, name: "Bea Agentb" },
    { id: w.homeworker.id, name: "Hana Homeworker" },
    { id: w.agent2.id, name: "Sam Secondshop" },
  ];

  type Counts = { enquiries: number; quotesSent: number; followUpsDone: number; bookings: number; conversion: number };
  function expectedFor(events: Ev[], id: string, range: [Date, Date]): Counts {
    const n = (kind: Ev["kind"]) => events.filter((e) => e.owner === id && e.kind === kind && e.at >= range[0] && e.at < range[1]).length;
    const c: Counts = { enquiries: n("enquiries"), quotesSent: n("quotesSent"), followUpsDone: n("followUpsDone"), bookings: n("bookings"), conversion: 0 };
    c.conversion = c.quotesSent > 0 ? Math.round((c.bookings / c.quotesSent) * 100) : 0;
    return c;
  }

  const ORDER = ["enquiries", "quotesSent", "followUpsDone", "bookings", "conversion"] as const;
  const text = (key: (typeof ORDER)[number], n: number) => (key === "conversion" ? `${n}%` : String(n));

  test("This month: counts, conversion (bookings / quotes sent), totals, notes, sorting with aria-sort, and the Today switch", async ({ page }) => {
    const w = await workWorld(page);
    const events = await seedActivity(page, w);
    await signIn(page, w.admin.email);
    await openOverview(page);
    const wins = windowsFor(new Date());
    const card = page.getByTestId("card-team-activity");
    await expect(card.getByTestId(`row-team-activity-${w.agent.id}`)).toBeVisible();
    // The default period is This week. The response-time column is a placeholder: "Avg. response time" last, every row
    // says "Coming soon", it is not sortable, and a muted "Reply times: coming soon" line replaces the slowest-to-reply note.
    await expect(page.getByTestId("switch-activity-period-week")).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByRole("columnheader", { name: "Avg. response time" })).toBeVisible();
    await expect(card.getByRole("columnheader", { name: "Avg. response time" }).getByRole("button")).toHaveCount(0);
    await expect(card.getByRole("columnheader")).toHaveCount(7);
    await expect(card.getByTestId(`cell-activity-response-${w.agent.id}`)).toHaveText("Coming soon");
    await expect(card.getByTestId("note-activity-reply-times")).toHaveText("Reply times: coming soon");
    await expect(card.getByText("Slowest to reply")).toHaveCount(0);

    const check = async (range: [Date, Date], periodWord: string) => {
      const ppl = people(w);
      const exp = new Map(ppl.map((p) => [p.id, expectedFor(events, p.id, range)]));
      for (const p of ppl) {
        const row = card.getByTestId(`row-team-activity-${p.id}`);
        await expect(row).toContainText(p.name);
        for (const [i, key] of ORDER.entries()) await expect(row.locator("td").nth(i + 1), `${p.name} ${key} ${periodWord}`).toHaveText(text(key, exp.get(p.id)![key]));
      }
      const sum = (k: "enquiries" | "quotesSent" | "followUpsDone" | "bookings") => ppl.reduce((s, p) => s + exp.get(p.id)![k], 0);
      const totals = card.getByTestId("row-team-activity-total");
      for (const [i, k] of (["enquiries", "quotesSent", "followUpsDone", "bookings"] as const).entries()) await expect(totals.locator("td").nth(i)).toHaveText(String(sum(k)));
      await expect(totals.locator("td").nth(4)).toHaveText(`${sum("quotesSent") > 0 ? Math.round((sum("bookings") / sum("quotesSent")) * 100) : 0}%`);
      return { ppl, exp };
    };

    // This month: Ann 3 enquiries, 4 quotes, 5 follow-ups, 2 bookings = 50%; Sam 1, 3, 2, 1 = 33%; Bea 4 enquiries only.
    await page.getByTestId("switch-activity-period-month").click();
    await expect(page.getByTestId("switch-activity-period-month")).toHaveAttribute("aria-pressed", "true");
    const month = await check(wins.month, "month");
    expect(month.exp.get(w.agent.id)).toEqual({ enquiries: 3, quotesSent: 4, followUpsDone: 5, bookings: 2, conversion: 50 });
    expect(month.exp.get(w.agent2.id)).toEqual({ enquiries: 1, quotesSent: 3, followUpsDone: 2, bookings: 1, conversion: 33 });

    // Sorting: default is bookings (aria-sort on its header), then each column reorders the rows, ties by name.
    const header = (key: string) => page.getByTestId(`sort-activity-${key}`).locator("xpath=ancestor::th");
    await expect(header("bookings")).toHaveAttribute("aria-sort", "descending");
    const order = () => rowIds(page, "card-team-activity", "row-team-activity-").then((ids) => ids.filter((i) => !i.endsWith("-total")));
    const sorted = (key: (typeof ORDER)[number]) =>
      [...month.ppl].sort((a, b) => month.exp.get(b.id)![key] - month.exp.get(a.id)![key] || (a.name < b.name ? -1 : 1)).map((p) => `row-team-activity-${p.id}`);
    for (const key of ["bookings", "enquiries", "quotesSent", "followUpsDone", "conversion"] as const) {
      await page.getByTestId(`sort-activity-${key}`).click();
      await expect(header(key), key).toHaveAttribute("aria-sort", "descending");
      for (const other of ORDER.filter((k) => k !== key)) await expect(header(other)).toHaveAttribute("aria-sort", "none");
      await expect.poll(order, key).toEqual(sorted(key));
    }
    expect(sorted("enquiries")[0]).toBe(`row-team-activity-${w.agentB.id}`); // Bea has the most enquiries (4)

    // Notes.
    await expect(page.getByTestId("note-activity-best-conversion")).toContainText("Ann Agent turns 50% of quotes into bookings this month.");
    await expect(page.getByTestId("note-activity-most-follow-ups")).toContainText("Ann Agent did 5 follow-ups this month.");

    // Today: only what happened today.
    await page.getByTestId("switch-activity-period-today").click();
    await expect(page.getByTestId("switch-activity-period-today")).toHaveAttribute("aria-pressed", "true");
    const today = await check(wins.today, "today");
    if (!londonToday().endsWith("-01")) {
      // (On the 1st the "month only" items are today's too, so the dynamic checks above are the whole story.)
      expect(today.exp.get(w.agent.id)).toMatchObject({ enquiries: 2, quotesSent: 2, followUpsDone: 3, bookings: 1 });
      expect(today.exp.get(w.agent2.id)).toMatchObject({ enquiries: 1, quotesSent: 1, followUpsDone: 2, bookings: 1, conversion: 100 });
    }
    const todayBest = [...today.ppl].sort((a, b) => today.exp.get(b.id)!.conversion - today.exp.get(a.id)!.conversion || (a.name < b.name ? -1 : 1))[0];
    await expect(page.getByTestId("note-activity-best-conversion")).toContainText(`${todayBest.name} turns ${today.exp.get(todayBest.id)!.conversion}% of quotes into bookings today.`);
    // The foreign agency's enquiry is in nobody's row.
    expect(await order()).toHaveLength(4);
  });
});

/* ======================================================================================= */

/* ======================================================================================= */

test.describe("who may see and ask for it", () => {
  test("an ordinary agent cannot open /agency/overview, and the page never renders for them", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    await page.goto("/agency/overview");
    await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible();
    await expect(page.getByTestId("section-profit-target")).toHaveCount(0);
    await expect(page.getByTestId("card-team-sales")).toHaveCount(0);
    for (const path of ["headline", "team-sales", "team-sales/export", "profit-trend", "team-activity?period=month"]) {
      const res = await page.request.get(`/api/v2/organization-overview/${path}`);
      expect(res.status(), `agent ${path}`).toBe(403);
    }
  });

  test("a branch manager asking the departures API for another branch gets 403; their own branch, and an admin's choice of branch, work; a foreign branch is refused", async ({ page }) => {
    const { w, make } = await depWorld(page);
    const s1 = await make("Shop one", 2);
    const s2 = await make("Shop two", 2, w.agent2);

    await signIn(page, w.manager1.email);
    for (const path of ["/api/v2/departures", "/api/v2/departures/summary?days=14"]) {
      const own = await page.request.get(`${path}${path.includes("?") ? "&" : "?"}branchId=${w.agency.branchId}`);
      expect(own.status(), `manager own branch ${path}`).toBe(200);
      const other = await page.request.get(`${path}${path.includes("?") ? "&" : "?"}branchId=${w.branch2Id}`);
      expect(other.status(), `manager other branch ${path} ${await other.text()}`).toBe(403);
      const foreign = await page.request.get(`${path}${path.includes("?") ? "&" : "?"}branchId=${w.foreign.branchId}`);
      expect(foreign.status(), `manager foreign branch ${path}`).toBe(403);
    }
    const own = await dataOf<{ rows: { bookingId: string }[] }>(await page.request.get(`/api/v2/departures?branchId=${w.agency.branchId}`));
    expect(own.rows.map((r) => r.bookingId)).toEqual([s1.bookingId]);

    await signIn(page, w.admin.email);
    const picked = await dataOf<{ rows: { bookingId: string }[] }>(await page.request.get(`/api/v2/departures?branchId=${w.branch2Id}`));
    expect(picked.rows.map((r) => r.bookingId)).toEqual([s2.bookingId]);
    const foreign = await page.request.get(`/api/v2/departures?branchId=${w.foreign.branchId}`);
    expect([403, 404], `admin asking for another agency's branch: ${foreign.status()}`).toContain(foreign.status());
    for (const path of [`team-sales?branchId=${w.foreign.branchId}`, `headline?branchId=${w.foreign.branchId}`, `team-activity?period=month&branchId=${w.foreign.branchId}`, `team-sales/export?branchId=${w.foreign.branchId}`]) {
      const res = await page.request.get(`/api/v2/organization-overview/${path}`);
      expect([403, 404], `admin ${path}: ${res.status()}`).toContain(res.status());
    }
  });
});

/* ======================================================================================= */

// One money world for every test that only LOOKS at the dashboard (helpers/shared-world.ts). Tests that tick, pay, add or remove
// something keep their own agency in the describes above.
test.describe("read-only views of one seeded agency", () => {
  const shared = sharedWorld(
    async (page) => {
      const w = await workWorld(page);
      return { w, m: await seedMoneyWorld(page, w) };
    },
    async () => undefined,
  );
  async function openWorld(page: Page) {
    const { w, m } = await shared.use(page);
    await signIn(page, w.admin.email);
    await openOverview(page);
    await expect(page.getByTestId(`row-team-sales-${w.agent.id}`)).toBeVisible();
    return { w, m };
  }
  const cell = (page: Page, rowId: string, n: number) => page.getByTestId(rowId).locator("td").nth(n);

  test("loads for the org admin with the new sections in order, no console errors, and the older cards gone", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      // The suite blocks anything outside the test server (the dev-only inspector script among them); that is not an app error.
      if (m.type() === "error" && !m.text().includes("ERR_BLOCKED_BY_CLIENT")) problems.push(`console.error: ${m.text()}`);
    });
    const { w } = await shared.use(page);
    await signIn(page, w.admin.email);
    await openOverview(page);
    for (const id of ["card-team-sales", "card-profit-trend", "card-departures", "card-balances", "card-team-activity"]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId("section-alert-strip")).toBeVisible();
    await expect(page.getByTestId("team-sales-loading")).toHaveCount(0);
    await expect(page.getByTestId("team-activity-loading")).toHaveCount(0);

    // Top to bottom.
    const order = ["section-profit-target", "section-alert-strip", "card-team-sales", "card-profit-trend", "card-departures", "card-team-activity"];
    const tops: number[] = [];
    for (const id of order) tops.push(await pageTop(page, id));
    expect(tops, `tops of ${order.join(", ")}`).toEqual([...tops].sort((a, b) => a - b));
    expect(new Set(tops).size).toBe(tops.length);
    // Departures and Balances share a row between the trend card and Team activity.
    const balancesTop = await pageTop(page, "card-balances");
    expect(balancesTop).toBeGreaterThan(tops[3]);
    expect(balancesTop).toBeLessThan(tops[5]);

    // The older cards below Team activity are removed: the briefing sample, Compare, Where profit comes from,
    // Homeworkers, Supplier league and the sales-health strip.
    for (const title of ["Luna's morning briefing", "Compare with earlier periods", "Where profit comes from", "Supplier league", "Sales health"]) {
      await expect(page.getByText(title, { exact: true }), title).toHaveCount(0);
    }
    for (const id of ["briefing-body", "admin-sales-health", "card-homeworkers-overview"]) await expect(page.getByTestId(id), id).toHaveCount(0);
    await expect(page.getByText("Sample", { exact: true })).toHaveCount(0);

    // The replaced cards: headline band, team performance, commission against target, departures and balances.
    for (const id of ["admin-headline-band", "card-multi-branch-stats", "commission-trend-card", "table-commission", "text-departures-summary", "link-departures-balances", "link-departures-tickets"]) {
      await expect(page.getByTestId(id), id).toHaveCount(0);
    }
    for (const title of ["Team performance", "Departures and balances", /^Commission against target/]) {
      await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test("Today / week / month profit, average per booking, % of target and made / still to make are the hand-added seeded figures", { tag: "@smoke" }, async ({ page }) => {
    const { w, m } = await shared.use(page);
    await signIn(page, w.admin.email);
    await openOverview(page);

    const now = new Date();
    const all = figuresOf(m, undefined, now);
    // The windows are doing work: today 244 + 30 + 60 + 50 + 40, and the month adds more on top.
    expect(all.today.profit).toBe(424);
    expect(all.today.bookings).toBe(4);
    expect(all.month.profit).toBeGreaterThan(all.today.profit);

    await expect(page.getByTestId("tile-profit-today-value")).toHaveText(gbp(all.today.profit));
    await expect(page.getByTestId("tile-profit-week-value")).toHaveText(gbp(all.week.profit));
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText(gbp(all.month.profit));
    await expect(page.getByTestId("tile-profit-today")).toContainText(`From ${plural(all.today.bookings, "booking")} today`);
    await expect(page.getByTestId("tile-profit-week")).toContainText(`From ${plural(all.week.bookings, "booking")}`);
    await expect(page.getByTestId("tile-profit-month")).toContainText(`${plural(all.month.bookings, "booking")} so far`);
    // Month profit includes upsells (30 today, 99 last month does not count); average = that profit / this month's bookings.
    await expect(page.getByTestId("tile-profit-avg-value")).toHaveText(gbp2(all.month.profit / all.month.bookings));

    // Today is compared with the same weekday last week (a 100 booking was made then; anything else on that day is in the facts).
    const lastWeek = windowsFor(now).today.map((d) => ukAddDays(d, -7)) as [Date, Date];
    const before = sumFacts(m.facts, lastWeek).profit;
    expect(before).toBeGreaterThanOrEqual(100);
    const diff = all.today.profit - before;
    const sameWeekday = weekdayName(londonToday());
    if (diff > 0) await expect(page.getByTestId("tile-profit-today-trend")).toHaveText(`▲ ${gbp(diff)} on last ${sameWeekday}`);
    else if (diff < 0) await expect(page.getByTestId("tile-profit-today-trend")).toHaveText(`▼ ${gbp(-diff)} on last ${sameWeekday}`);
    else await expect(page.getByTestId("tile-profit-today-trend")).toHaveCount(0);
    for (const key of ["week", "month", "avg"]) {
      const trend = page.getByTestId(`tile-profit-${key}-trend`);
      if ((await trend.count()) > 0) await expect(trend).toHaveText(/^[▲▼] /);
    }

    // The target: 4,000 + 1,000 shop targets.
    const target = m.targets.shop1 + m.targets.shop2;
    const remaining = Math.max(0, target - all.month.profit);
    const pct = pctOfTarget(all.month.profit, target);
    const today = londonToday();
    const daysLeft = workingDaysLeftInMonth(today);
    await expect(page.getByTestId("text-target-title")).toHaveText(`${monthName(today)} target`);
    await expect(page.getByTestId("text-target-chip")).toHaveText(daysLeft > 0 ? plural(daysLeft, "working day") + " left" : "No working days left");
    await expect(page.getByTestId("target-ring")).toHaveAttribute("role", "img");
    await expect(page.getByTestId("target-ring")).toHaveAttribute("aria-label", `${pct}% of target reached`);
    await expect(page.getByTestId("target-ring")).toContainText(`of ${gbp(target)}`);
    await expect(page.getByTestId("text-target-made")).toHaveText(gbp(all.month.profit));
    await expect(page.getByTestId("text-target-remaining")).toHaveText(gbp(remaining));
    await expect(page.getByTestId("link-target-set")).toHaveCount(0);
    if (daysLeft > 0) {
      const avg = all.month.profit / all.month.bookings;
      const perDay = remaining / daysLeft;
      await expect(page.getByTestId("text-target-sentence")).toContainText(`${gbp(perDay)} a working day`);
      await expect(page.getByTestId("text-target-sentence")).toContainText(`roughly ${plural(Math.ceil(perDay / avg), "booking")} a day at your average of ${gbp2(avg)}`);
    }

    // The server's own stats agree with the tiles (profit per window, this month's bookings, and the upsell commission inside the month).
    const stats = await dataOf<{ kpis: { todayCommission: number; weekCommission: number; monthCommission: number; monthBookingsCount: number; monthUpsellCommission: number } }>(
      await page.request.get("/api/v2/organization-overview/stats"),
    );
    expect(Number(stats.kpis.todayCommission)).toBe(all.today.profit);
    expect(Number(stats.kpis.weekCommission)).toBe(all.week.profit);
    expect(Number(stats.kpis.monthCommission)).toBe(all.month.profit);
    expect(Number(stats.kpis.monthBookingsCount)).toBe(all.month.bookings);
    // Upsells are the facts that add profit without a booking. One is always added today, so this is never zero.
    const monthUpsell = m.facts.filter((x) => x.bookings === 0 && x.at >= windowsFor(now).month[0] && x.at < windowsFor(now).month[1]).reduce((sum, x) => sum + x.profit, 0);
    expect(monthUpsell).toBeGreaterThan(0);
    expect(Number(stats.kpis.monthUpsellCommission)).toBe(monthUpsell);

    // The server agrees with the screen.
    const api = await dataOf<{ month: { profit: number; bookings: number }; today: { profit: number }; workingDaysLeft: number }>(await page.request.get("/api/v2/organization-overview/headline"));
    expect(Number(api.month.profit)).toBe(all.month.profit);
    expect(Number(api.today.profit)).toBe(all.today.profit);
    expect(api.workingDaysLeft).toBe(daysLeft);
  });

  test("Profit by month shows six months, the previous month's bookings and upsells by their own dates, and the target marker", async ({ page }) => {
    const { w, m } = await shared.use(page);
    await signIn(page, w.admin.email);
    await openOverview(page);
    const now = new Date();
    const wins = windowsFor(now);
    const keys: string[] = [];
    const [y, mo] = londonToday().split("-").map(Number);
    for (let i = 5; i >= 0; i -= 1) {
      const idx = y * 12 + (mo - 1) - i;
      keys.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`);
    }
    await expect(page.locator('[data-testid^="bar-profit-"]')).toHaveCount(6);
    expect(await rowIds(page, "card-profit-trend", "bar-profit-")).toEqual(keys.map((k) => `bar-profit-${k}`));
    const prev = sumFacts(m.facts, wins.prevMonth).profit;
    expect(prev).toBeGreaterThanOrEqual(999); // 900 booking + 99 upsell, both made before this month began
    await expect(page.getByTestId(`bar-profit-${keys[4]}`)).toContainText(gbp(prev));
    await expect(page.getByTestId(`bar-profit-${keys[5]}`)).toContainText(gbp(sumFacts(m.facts, wins.month).profit));
    await expect(page.getByTestId(`bar-profit-${keys[0]}`)).toContainText("£0");
    // Only this month has a target (4,000 + 1,000). The scale is 1.2 x the larger of the target and the biggest month.
    const biggest = Math.max(5000, prev, sumFacts(m.facts, wins.month).profit);
    await expect(page.getByTestId("text-profit-trend-footnote")).toHaveText(`Dashed line: £5,000 target. Scale to ${gbp(biggest * 1.2)}.`);
  });

  test("All view: every person's today / week / month / average / target text, no unassigned row, highest month first, and the total still equals the month tile", async ({ page }) => {
    const { w, m } = await openWorld(page);
    const people = [
      { id: w.agent.id, name: m.names.ann, target: m.targets.ann },
      { id: w.agentB.id, name: m.names.bea, target: m.targets.bea },
      { id: w.agent2.id, name: m.names.sam, target: m.targets.sam },
      { id: w.homeworker.id, name: m.names.hana, target: 0 },
      { id: m.evil.id, name: m.evil.name, target: 0 },
    ];
    const f = new Map(people.map((p) => [p.id, figuresOf(m, p.id)]));
    // Highest month profit first; ties by name.
    const expectedOrder = [...people].sort((a, b) => f.get(b.id)!.month.profit - f.get(a.id)!.month.profit || (a.name < b.name ? -1 : 1));
    expect(await rowIds(page, "card-team-sales", "row-team-sales-")).toEqual([...expectedOrder.map((p) => `row-team-sales-${p.id}`), "row-team-sales-total"]);

    for (const p of people) {
      const fig = f.get(p.id)!;
      const row = `row-team-sales-${p.id}`;
      await expect(page.getByTestId(row)).toContainText(p.name);
      await expect(cell(page, row, 1), p.name).toHaveText(gbp(fig.today.profit));
      await expect(cell(page, row, 2), p.name).toHaveText(gbp(fig.week.profit));
      await expect(cell(page, row, 3), p.name).toHaveText(gbp(fig.month.profit));
      await expect(cell(page, row, 4), p.name).toHaveText(avgText(fig.month));
      if (p.target > 0) {
        const pct = pctOfTarget(fig.month.profit, p.target);
        await expect(cell(page, row, 5), p.name).toContainText(`${pct}% of ${gbp(p.target)} · ${gbp(Math.max(0, p.target - fig.month.profit))} to go`);
      } else {
        await expect(cell(page, row, 5), p.name).toContainText("No target set");
        await expect(cell(page, row, 5).getByRole("link", { name: "Set target" })).toHaveAttribute("href", "/agency/targets/agents");
      }
    }
    // Sam beat the 100 target: 0 to go, not negative. Bea has nothing: 0% and all 500 to go.
    await expect(cell(page, `row-team-sales-${w.agent2.id}`, 5)).toContainText("· £0 to go");
    await expect(cell(page, `row-team-sales-${w.agentB.id}`, 5)).toContainText("0% of £500 · £500 to go");

    // Nobody-owned money (the manager's 40 booking) has no row of its own...
    const un = figuresOf(m, w.manager1.id);
    expect(un.today.profit).toBe(40);
    await expect(page.getByTestId("row-team-sales-unassigned")).toHaveCount(0);
    await expect(page.getByText("Other / unassigned")).toHaveCount(0);

    // ...but it stays in the total, so the total is the true total (more than the rows add up to) and equals the month tile.
    const all = figuresOf(m, undefined);
    await expect(cell(page, "row-team-sales-total", 0)).toHaveText(gbp(all.today.profit));
    await expect(cell(page, "row-team-sales-total", 1)).toHaveText(gbp(all.week.profit));
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(all.month.profit));
    await expect(cell(page, "row-team-sales-total", 3)).toHaveText(avgText(all.month));
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText(gbp(all.month.profit));
    await expect(page.getByTestId("row-team-sales-total")).toContainText("Total, everyone");
    const rowsSum = people.reduce((s, p) => s + f.get(p.id)!.month.profit, 0);
    expect(all.month.profit - rowsSum, "the unassigned money is in the total but in no row").toBeCloseTo(un.month.profit, 2);
    // Combined target: only people WITH a target count (Ann 1,000 + Bea 500 + Sam 100 = 1,600), against their own profit.
    const withTarget = people.filter((p) => p.target > 0).reduce((s, p) => s + f.get(p.id)!.month.profit, 0);
    await expect(cell(page, "row-team-sales-total", 4)).toHaveText(`${pctOfTarget(withTarget, 1600)}% of ${gbp(1600)} combined`);
  });

  test("the metric switch changes every cell to Sales value or Bookings; the average per booking and target columns do not change", async ({ page }) => {
    const { w, m } = await openWorld(page);
    const sam = figuresOf(m, w.agent2.id);
    const ann = figuresOf(m, w.agent.id);
    const all = figuresOf(m, undefined);
    const row = `row-team-sales-${w.agent.id}`;
    await expect(page.getByTestId("switch-team-metric-profit")).toHaveAttribute("aria-pressed", "true");
    const avgBefore = await cell(page, row, 4).innerText();

    await page.getByTestId("switch-team-metric-sales").click();
    await expect(page.getByTestId("switch-team-metric-sales")).toHaveAttribute("aria-pressed", "true");
    expect(ann.today.sales).toBe(2400 + 60); // A1 sold 2,400 and the 60 upsell was added today
    await expect(cell(page, row, 1)).toHaveText(gbp(ann.today.sales));
    await expect(cell(page, row, 2)).toHaveText(gbp(ann.week.sales));
    await expect(cell(page, row, 3)).toHaveText(gbp(ann.month.sales));
    await expect(cell(page, `row-team-sales-${w.agent2.id}`, 3)).toHaveText(gbp(sam.month.sales));
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(all.month.sales));
    await expect(cell(page, row, 4)).toHaveText(avgBefore);

    await page.getByTestId("switch-team-metric-bookings").click();
    await expect(cell(page, row, 1)).toHaveText(String(ann.today.bookings));
    await expect(cell(page, row, 3)).toHaveText(String(ann.month.bookings));
    await expect(cell(page, `row-team-sales-${w.agent2.id}`, 3)).toHaveText(String(sam.month.bookings));
    await expect(cell(page, "row-team-sales-total", 0)).toHaveText(String(all.today.bookings));
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(String(all.month.bookings));
    await expect(cell(page, row, 4)).toHaveText(avgBefore);
    await expect(cell(page, row, 5)).toContainText("of £1,000");

    await page.getByTestId("switch-team-metric-profit").click();
    await expect(cell(page, row, 3)).toHaveText(gbp(ann.month.profit));
  });

  test("Agency, Homeworkers and Shop views list the right people with their own totals", async ({ page }) => {
    const { w, m } = await openWorld(page);
    const rows = () => rowIds(page, "card-team-sales", "row-team-sales-");
    const monthOf = (...ids: string[]) => ids.reduce((s, id) => s + figuresOf(m, id).month.profit, 0);
    const person = (id: string) => `row-team-sales-${id}`;

    await page.getByTestId("chips-team-view-agency").click();
    await expect(page.getByTestId("chips-team-view-agency")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(person(w.homeworker.id))).toHaveCount(0);
    await expect(page.getByTestId("row-team-sales-unassigned")).toHaveCount(0);
    expect((await rows()).sort()).toEqual([person(w.agent.id), person(w.agentB.id), person(w.agent2.id), person(m.evil.id), "row-team-sales-total"].sort());
    await expect(page.getByTestId("row-team-sales-total")).toContainText("Total, agency staff");
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(monthOf(w.agent.id, w.agentB.id, w.agent2.id, m.evil.id)));
    await expect(cell(page, "row-team-sales-total", 4)).toHaveText(`${pctOfTarget(monthOf(w.agent.id, w.agentB.id, w.agent2.id), 1600)}% of ${gbp(1600)} combined`);
    await expect(page.getByTestId("row-team-shops")).toHaveCount(0);

    await page.getByTestId("chips-team-view-home").click();
    await expect.poll(rows).toEqual([person(w.homeworker.id), "row-team-sales-total"]);
    await expect(page.getByTestId("row-team-sales-total")).toContainText("Total, homeworkers");
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(monthOf(w.homeworker.id)));
    await expect(cell(page, "row-team-sales-total", 4)).toHaveText("No targets set"); // the homeworker has no target

    // Shop: the picker row shows, starting with the first shop alphabetically ("Second shop" before "Shop").
    await page.getByTestId("chips-team-view-shop").click();
    await expect(page.getByTestId("row-team-shops")).toBeVisible();
    await expect(page.getByTestId(`chips-team-shop-${w.branch2Id}`)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(rows).toEqual([person(w.agent2.id), "row-team-sales-total"]);
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(monthOf(w.agent2.id)));
    await expect(cell(page, "row-team-sales-total", 4)).toHaveText(`${pctOfTarget(monthOf(w.agent2.id), 100)}% of ${gbp(100)} combined`);
    await page.getByTestId(`chips-team-shop-${w.agency.branchId}`).click();
    await expect(page.getByTestId(`chips-team-shop-${w.agency.branchId}`)).toHaveAttribute("aria-pressed", "true");
    // The Shop view is that shop's own figures: its people (no row for the money that belongs to nobody on the roster, the
    // manager-owned booking made in shop one) and a total that still includes that money.
    await expect.poll(async () => (await rows()).sort()).toEqual([person(w.agent.id), person(w.agentB.id), person(m.evil.id), "row-team-sales-total"].sort());
    await expect(page.getByTestId(person(w.agent2.id))).toHaveCount(0);
    await expect(page.getByTestId(person(w.homeworker.id))).toHaveCount(0);
    await expect(page.getByTestId("row-team-sales-unassigned")).toHaveCount(0);
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(monthOf(w.agent.id, w.agentB.id, m.evil.id, w.manager1.id)));
    // Only Ann and Bea have a target here (1,000 + 500), counted against their own profit.
    await expect(cell(page, "row-team-sales-total", 4)).toHaveText(`${pctOfTarget(monthOf(w.agent.id, w.agentB.id), 1500)}% of ${gbp(1500)} combined`);

    await page.getByTestId("chips-team-view-all").click();
    await expect(page.getByTestId("row-team-shops")).toHaveCount(0);
    await expect(page.getByTestId("row-team-sales-unassigned")).toHaveCount(0);
  });

  test("Export downloads team-sales-YYYY-MM-DD.csv whose rows match the table, with a formula-looking name neutralised and 'to go' as the sum of each person's own shortfall", async ({ page }) => {
    const { w, m } = await openWorld(page);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("button-admin-export").click()]);
    const stamp = londonToday();
    expect(download.suggestedFilename()).toMatch(/^team-sales-\d{4}-\d{2}-\d{2}\.csv$/);
    expect([`team-sales-${stamp}.csv`, `team-sales-${addDays(stamp, 1)}.csv`]).toContain(download.suggestedFilename());
    const path = await download.path();
    const raw = await readFile(path, "utf8");
    expect(raw.charCodeAt(0), "UTF-8 byte order mark").toBe(0xfeff);
    expect(raw.endsWith("\r\n")).toBe(true);
    const rows = parseCsv(raw.slice(1));

    expect(rows[0]).toEqual([
      "Name", "Type", "Branch", "Profit today", "Sales today", "Bookings today", "Profit this week", "Sales this week", "Bookings this week",
      "Profit this month", "Sales this month", "Bookings this month", "Avg profit per booking", "Month target", "To go",
    ]);
    const byName = new Map(rows.slice(1).map((r) => [r[0], r]));
    const [shop1] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [w.agency.branchId]);
    const [hwBranch] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [w.homeworker.branchId]);

    const line = (id: string, name: string, type: string, branch: string, target: number): string[] => {
      const f = figuresOf(m, id);
      const p = (t: Totals) => [t.profit.toFixed(2), t.sales.toFixed(2), String(t.bookings)];
      return [
        name, type, branch, ...p(f.today), ...p(f.week), ...p(f.month),
        (f.month.bookings > 0 ? f.month.profit / f.month.bookings : 0).toFixed(2),
        target > 0 ? target.toFixed(2) : "",
        target > 0 ? Math.max(0, target - f.month.profit).toFixed(2) : "",
      ];
    };
    expect(byName.get(m.names.ann)).toEqual(line(w.agent.id, m.names.ann, "Shop staff", shop1.name, m.targets.ann));
    expect(byName.get(m.names.hana)).toEqual(line(w.homeworker.id, m.names.hana, "Homeworker", hwBranch.name, 0));
    expect(byName.get(m.names.bea)).toEqual(line(w.agentB.id, m.names.bea, "Shop staff", shop1.name, m.targets.bea));
    // A name that starts with "=" is stored as text (leading apostrophe) so a spreadsheet will not run it.
    expect(byName.has(m.evil.name), "the raw formula must not appear as a cell").toBe(false);
    expect(byName.get(`'${m.evil.name}`)?.[0]).toBe(`'=HYPERLINK(1+1) Formula`);
    for (const r of rows) for (const c of r) expect(/^[=@]/.test(c), `cell ${c}`).toBe(false);

    // The export has no "Other / unassigned" row either.
    expect(byName.has("Other / unassigned")).toBe(false);

    // Team total: all money including the unassigned (which has no row); combined target 1,600; "to go" is Ann's shortfall + Sam's 0 + Bea's 500,
    // NOT 1,600 minus total profit.
    const all = figuresOf(m, undefined);
    const annMonth = figuresOf(m, w.agent.id).month.profit;
    const total = byName.get("Team total");
    expect(total?.slice(3, 12)).toEqual([
      all.today.profit.toFixed(2), all.today.sales.toFixed(2), String(all.today.bookings),
      all.week.profit.toFixed(2), all.week.sales.toFixed(2), String(all.week.bookings),
      all.month.profit.toFixed(2), all.month.sales.toFixed(2), String(all.month.bookings),
    ]);
    expect(total?.[12]).toBe((all.month.profit / all.month.bookings).toFixed(2));
    expect(total?.[13]).toBe("1600.00");
    const toGo = Math.max(0, 1000 - annMonth) + 0 + 500;
    expect(total?.[14]).toBe(toGo.toFixed(2));
    expect(total?.[14]).not.toBe(Math.max(0, 1600 - all.month.profit).toFixed(2));
    // The same figures are on screen.
    await expect(cell(page, "row-team-sales-total", 2)).toHaveText(gbp(all.month.profit));
  });

  test("choosing a shop changes the tiles, the target card and the team list to that shop's figures", async ({ page }) => {
    const { w, m } = await shared.use(page);
    await signIn(page, w.admin.email);
    await openOverview(page);
    const all = figuresOf(m, undefined);
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText(gbp(all.month.profit));
    await expect(page.getByTestId("select-admin-dashboard-branch")).toBeVisible();

    const [shop2] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [w.branch2Id]);
    await chooseOption(page, page.getByTestId("select-admin-dashboard-branch"), shop2.name);

    const sam = figuresOf(m, w.agent2.id);
    expect(sam.today.profit).toBe(60);
    await expect(page.getByTestId("tile-profit-today-value")).toHaveText(gbp(sam.today.profit));
    await expect(page.getByTestId("tile-profit-week-value")).toHaveText(gbp(sam.week.profit));
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText(gbp(sam.month.profit));
    await expect(page.getByTestId("tile-profit-avg-value")).toHaveText(gbp2(sam.month.profit / sam.month.bookings));
    // Shop two's own target of 1,000.
    await expect(page.getByTestId("text-target-made")).toHaveText(gbp(sam.month.profit));
    await expect(page.getByTestId("text-target-remaining")).toHaveText(gbp(Math.max(0, 1000 - sam.month.profit)));
    await expect(page.getByTestId("target-ring")).toHaveAttribute("aria-label", `${pctOfTarget(sam.month.profit, 1000)}% of target reached`);
    // The team list is that shop's people only.
    await expect.poll(() => rowIds(page, "card-team-sales", "row-team-sales-")).toEqual([`row-team-sales-${w.agent2.id}`, "row-team-sales-total"]);
    await expect(page.getByTestId("row-team-sales-total").locator("td").nth(2)).toHaveText(gbp(sam.month.profit));
    await expect(page.getByTestId(`row-team-activity-${w.agent.id}`)).toHaveCount(0);
    // The page is already scoped to one shop, so the Team sales card offers no Shop chip.
    await expect(page.getByTestId("chips-team-view-shop")).toHaveCount(0);
    await expect(page.getByTestId("chips-team-view-agency")).toBeVisible();
    // The balances list link carries the picked shop, and the list page is scoped to it.
    await expect(page.getByTestId("button-balances-chase")).toHaveAttribute("href", `/agency/departures/balances?branchId=${w.branch2Id}`);

    await chooseOption(page, page.getByTestId("select-admin-dashboard-branch"), "All branches");
    await expect(page.getByTestId("button-balances-chase")).toHaveAttribute("href", "/agency/departures/balances");
    await expect(page.getByTestId("tile-profit-month-value")).toHaveText(gbp(all.month.profit));
    await expect(page.getByTestId(`row-team-sales-${w.agent.id}`)).toBeVisible();
    await expect(page.getByTestId("chips-team-view-shop")).toBeVisible();
  });
});
