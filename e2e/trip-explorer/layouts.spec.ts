import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { dealOf, fmtDay, openFilters, openTripExplorer, pounds, seedPagingWorld, seedTripWorld, sumOf, visibleRowIds, type SeededDeal, type TripWorld } from "../helpers/trip-explorer";

/**
 * The five layouts (table, cards, board, calendar, summary), the detail panel and the single-agent view. Expected figures come from
 * the seeded plan, never from the screen under test.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "£2.6k" from £1,000 up, whole pounds below (the way the board and the charts shorten an amount). */
function short(n: number): string {
  return n >= 1000 ? `£${(n / 1000).toFixed(1)}k` : `£${Math.round(n)}`;
}

function monthKeys(today: string, count: number): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const index = y * 12 + (m - 1) + i;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  });
}

const monthLabel = (key: string): string => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

async function layout(page: Page, name: "table" | "cards" | "board" | "calendar" | "summary"): Promise<void> {
  await page.getByTestId(`button-trip-layout-${name}`).click();
  await expect(page.getByTestId(`button-trip-layout-${name}`)).toHaveAttribute("aria-pressed", "true");
}

/** The text of one chart as [label, value] pairs, read from its innerText. */
async function chartPairs(page: Page, name: string): Promise<Array<[string, string]>> {
  const lines = (await page.getByTestId(`chart-trip-${name}`).innerText()).split("\n").map((l) => l.trim()).filter(Boolean).slice(1);
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i], lines[i + 1]]);
  return pairs;
}

test.describe("Trip Explorer layouts (owner of a seeded agency)", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w: TripWorld) => {
    await signIn(page, w.agency.adminEmail);
  });

  async function open(page: Page): Promise<TripWorld> {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    return w;
  }

  test("Cards: one card per row with kind, status, client, title, travel date, guests and price; the choice survives a reload", async ({ page }) => {
    const w = await open(page);
    await layout(page, "cards");
    await expect(page.getByTestId("table-trip")).toHaveCount(0);
    await expect.poll(async () => page.locator('[data-testid^="card-trip-"]').count()).toBe(w.deals.length);
    const card = page.getByTestId(`card-trip-${dealOf(w, "ann-quote").rowId}`);
    await expect(card).toContainText("Quote");
    await expect(card).toContainText("Quoted");
    await expect(card).toContainText(dealOf(w, "ann-quote").clientName);
    await expect(card).toContainText(dealOf(w, "ann-quote").title);
    await expect(card).toContainText(fmtDay(dealOf(w, "ann-quote").travelDate ?? ""));
    await expect(card).toContainText("2 adults, 1 child");
    await expect(card).toContainText("£4,000");
    await expect(page.getByTestId("text-trip-page")).toHaveText(`Showing 1 to ${w.deals.length} of ${w.deals.length}`);
    // Filters carry over between layouts.
    await page.getByTestId("tile-trip-booking").click();
    await expect.poll(async () => page.locator('[data-testid^="card-trip-"]').count()).toBe(2);

    await page.reload();
    await expect(page.getByTestId("button-trip-layout-cards")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`card-trip-${dealOf(w, "ann-quote").rowId}`)).toBeVisible();
  });

  test("Board with every kind: one column per kind with its count and total, cards inside", async ({ page }) => {
    const w = await open(page);
    await layout(page, "board");
    for (const [kind, label] of [["enquiry", "Enquiries"], ["quote", "Quotes"], ["booking", "Bookings"]] as const) {
      const deals = w.deals.filter((d) => d.kind === kind);
      const s = sumOf(deals);
      const column = page.getByTestId(`column-trip-${kind}`);
      await expect(column).toBeVisible();
      await expect(column.getByRole("heading", { name: label })).toBeVisible();
      await expect(column).toContainText(`${s.count} · ${short(s.price)}`);
      for (const d of deals) await expect(column.getByTestId(`card-trip-${d.rowId}`)).toBeVisible();
      await expect(column.locator('[data-testid^="card-trip-"]')).toHaveCount(deals.length);
    }
    const quoteCard = page.getByTestId(`column-trip-quote`).getByTestId(`card-trip-${dealOf(w, "ann-quote").rowId}`);
    await expect(quoteCard).toContainText(dealOf(w, "ann-quote").clientName);
    await expect(quoteCard).toContainText("£4.0k");
  });

  test("Board with one kind: one column per stored status, each with its count (an empty status still has its column)", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("tile-trip-quote").click();
    await layout(page, "board");
    const quotes = w.deals.filter((d) => d.kind === "quote");
    const expected: Array<[string, string, SeededDeal[]]> = [
      ["quote:quoted", "Quoted", quotes.filter((d) => d.status === "quote:quoted")],
      ["quote:in_play", "In play", quotes.filter((d) => d.status === "quote:in_play")],
      ["quote:lost", "Lost", quotes.filter((d) => d.status === "quote:lost")],
      ["quote:archived", "Archived", []],
    ];
    await expect(page.locator('[data-testid^="column-trip-"]')).toHaveCount(4);
    for (const [key, label, deals] of expected) {
      const column = page.getByTestId(`column-trip-${key}`);
      await expect(column.getByRole("heading", { name: label })).toBeVisible();
      await expect(column).toContainText(`${deals.length} · ${short(sumOf(deals).price)}`);
      await expect(column.locator('[data-testid^="card-trip-"]')).toHaveCount(deals.length);
    }
    await expect(page.getByTestId(`column-trip-quote:lost`).getByTestId(`card-trip-${dealOf(w, "ann-lost").rowId}`)).toBeVisible();
    // A booking tile has Booked and Lost columns.
    await page.getByTestId("tile-trip-booking").click();
    await expect(page.locator('[data-testid^="column-trip-"]')).toHaveCount(2);
    await expect(page.getByTestId("column-trip-booking:BOOKED").locator('[data-testid^="card-trip-"]')).toHaveCount(2);
  });

  test("Board, Calendar and Summary say 'Nothing matches these filters.' when nothing matches", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("input-trip-search").fill(`nothing-${w.tag}-nothing`);
    for (const name of ["table", "cards", "board", "calendar", "summary"] as const) {
      await layout(page, name);
      await expect(page.getByTestId("state-trip-empty")).toHaveText("Nothing matches these filters.");
    }
  });

  test("Calendar: twelve months from this one, each with its trips by travel date, a count and a total; empty months say so", async ({ page }) => {
    const w = await open(page);
    await layout(page, "calendar");
    const months = monthKeys(w.today, 12);
    await expect(page.locator('[data-testid^="month-trip-"]')).toHaveCount(12);
    for (const month of months) {
      const section = page.getByTestId(`month-trip-${month}`);
      await expect(section.getByRole("heading", { name: monthLabel(month) })).toBeVisible();
      const deals = w.deals.filter((d) => d.travelDate?.startsWith(month));
      const s = sumOf(deals);
      if (deals.length === 0) {
        await expect(section).toContainText("Nothing yet");
        await expect(section).toContainText("0 trips");
        continue;
      }
      await expect(section).toContainText(`${deals.length} ${deals.length === 1 ? "trip" : "trips"}`);
      await expect(section).toContainText(pounds(s.price));
      const shown = Math.min(4, deals.length);
      await expect(section.locator('[data-testid^="card-trip-"]')).toHaveCount(shown);
      if (deals.length > 4) await expect(section).toContainText(`+ ${deals.length - 4} more`);
    }
    // A trip in the past (the 'already travelled' enquiry) belongs to no month shown.
    await expect(page.getByTestId(`card-trip-${dealOf(w, "bea-past").rowId}`)).toHaveCount(0);
    // A calendar entry opens the detail panel.
    const withDate = w.deals.find((d) => d.travelDate && months.includes(d.travelDate.slice(0, 7)));
    expect(withDate).toBeDefined();
    if (withDate) {
      await page.getByTestId(`card-trip-${withDate.rowId}`).click();
      await expect(page.getByTestId("panel-trip-detail")).toContainText(withDate.clientName);
    }
  });

  test("Calendar follows the filters: only bookings when the Bookings tile is chosen", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("tile-trip-booking").click();
    await layout(page, "calendar");
    const months = monthKeys(w.today, 12);
    const bookings = w.deals.filter((d) => d.kind === "booking" && d.travelDate && months.includes(d.travelDate.slice(0, 7)));
    await expect.poll(async () => page.locator('[data-testid^="card-trip-"]').count()).toBe(bookings.length);
  });

  test("Summary: four charts over the whole filtered set, with the right bars", async ({ page }) => {
    const w = await open(page);
    await layout(page, "summary");
    for (const name of ["status", "agent", "month", "destination"]) await expect(page.getByTestId(`chart-trip-${name}`)).toBeVisible();
    await expect(page.getByTestId("table-trip")).toHaveCount(0);

    await expect(page.getByTestId("chart-trip-status")).toContainText("How many, by status");
    const statusPairs = await chartPairs(page, "status");
    const counts = new Map<string, number>();
    for (const d of w.deals) counts.set(d.status, (counts.get(d.status) ?? 0) + 1);
    expect(statusPairs.map(([, v]) => Number(v))).toEqual([...statusPairs.map(([, v]) => Number(v))].sort((a, b) => b - a));
    expect(statusPairs.map(([, v]) => Number(v)).sort()).toEqual([...counts.values()].sort().map(Number));
    expect(statusPairs.map(([l]) => l)).toEqual(expect.arrayContaining(["Quoted", "Active", "Booked", "In play"]));
    expect(statusPairs.find(([l]) => l === "Quoted")?.[1]).toBe("4");

    await expect(page.getByTestId("chart-trip-agent")).toContainText("Profit by agent");
    const agentPairs = await chartPairs(page, "agent");
    const expectedAgents = (["ann", "bea", "sam", "hana"] as const)
      .map((who) => [w.people[who].name, pounds(sumOf(w.deals.filter((d) => d.who === who)).profit)] as [string, string])
      .sort((a, b) => Number(b[1].replace(/\D/g, "")) - Number(a[1].replace(/\D/g, "")));
    expect(agentPairs).toEqual(expectedAgents);

    await expect(page.getByTestId("chart-trip-month")).toContainText("Holiday value by travel month");
    const monthPairs = await chartPairs(page, "month");
    const byMonth = new Map<string, number>();
    for (const d of w.deals) if (d.travelDate) byMonth.set(d.travelDate.slice(0, 7), (byMonth.get(d.travelDate.slice(0, 7)) ?? 0) + d.price);
    expect(monthPairs).toEqual([...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, v]) => [monthLabel(m), short(v)]));

    await expect(page.getByTestId("chart-trip-destination")).toContainText("Top destinations by value");
    const majorca = w.deals.filter((d) => d.destination === "Majorca").reduce((s, d) => s + d.price, 0);
    expect(await chartPairs(page, "destination")).toEqual([["Majorca", short(majorca)], ["Tenerife", short(1500)]]);

    // The charts follow the filters.
    await page.getByTestId("tile-trip-booking").click();
    await expect.poll(async () => (await chartPairs(page, "status")).map(([l, v]) => `${l}=${v}`)).toEqual(["Booked=2"]);
  });

  test("the layout choice is remembered for the user", async ({ page }) => {
    await open(page);
    await layout(page, "summary");
    await page.reload();
    await expect(page.getByTestId("chart-trip-status")).toBeVisible();
    await expect(page.getByTestId("button-trip-layout-summary")).toHaveAttribute("aria-pressed", "true");
    await layout(page, "table");
  });
});

test.describe("Trip Explorer detail panel (owner of a seeded agency)", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w: TripWorld) => {
    await signIn(page, w.agency.adminEmail);
  });

  async function open(page: Page): Promise<TripWorld> {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    return w;
  }

  test("a quote opens in the panel with its facts, and the close button shuts it", async ({ page }) => {
    const w = await open(page);
    const d = dealOf(w, "ann-quote");
    await page.getByTestId(`row-trip-${d.rowId}`).getByRole("button", { name: d.clientName }).click();
    const panel = page.getByTestId("panel-trip-detail");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { name: d.clientName })).toBeVisible();
    await expect(panel).toContainText(d.title);
    await expect(panel).toContainText("Quote");
    await expect(panel).toContainText("Quoted");
    const facts: Record<string, string> = {
      travel: fmtDay(d.travelDate ?? ""),
      nights: "7",
      guests: "2 adults, 1 child",
      price: "£4,000",
      profit: "£400",
      margin: "10%",
      created: fmtDay(w.today),
      agent: w.people.ann.name,
      source: "Facebook",
      destination: "Majorca",
    };
    for (const [key, value] of Object.entries(facts)) await expect(page.getByTestId(`fact-trip-${key}`), key).toContainText(value);
    // This page never sends messages.
    await expect(panel.getByRole("button", { name: /reminder/i })).toHaveCount(0);
    await expect(panel.getByText(/send reminder/i)).toHaveCount(0);

    await page.getByTestId("button-trip-detail-close").click();
    await expect(page.getByTestId("panel-trip-detail")).toHaveCount(0);
  });

  test("an enquiry's panel shows its budget as the price, and no profit or margin", async ({ page }) => {
    const w = await open(page);
    const d = dealOf(w, "ann-enq");
    await page.getByTestId(`row-trip-${d.rowId}`).getByRole("button", { name: d.clientName }).click();
    await expect(page.getByTestId("panel-trip-detail")).toContainText("Enquiry");
    await expect(page.getByTestId("fact-trip-price")).toContainText("£3,000");
    await expect(page.getByTestId("fact-trip-profit")).toContainText("—");
    await expect(page.getByTestId("fact-trip-margin")).toContainText("—");
    await expect(page.getByTestId("fact-trip-source")).toContainText("Phone");
    await expect(page.getByTestId("link-trip-open-deal")).toHaveText("Open enquiry");
  });

  test("a booking's panel shows its reference, and 'Open client' goes to the client", async ({ page }) => {
    const w = await open(page);
    const d = dealOf(w, "ann-book");
    await page.getByTestId(`row-trip-${d.rowId}`).getByRole("button", { name: d.clientName }).click();
    await expect(page.getByTestId("panel-trip-detail")).toContainText(`${d.reference} · ${d.title}`);
    await expect(page.getByTestId("panel-trip-detail")).toContainText("Booked");
    await expect(page.getByTestId("fact-trip-price")).toContainText("£8,000");
    await expect(page.getByTestId("fact-trip-profit")).toContainText("£800");
    await expect(page.getByTestId("link-trip-open-deal")).toHaveText("Open booking");
    const client = page.getByTestId("link-trip-open-client");
    await expect(client).toHaveText("Open client");
    await expect(client).toHaveAttribute("href", `/clients/${d.clientId}`);
    await client.click();
    await expect(page).toHaveURL(new RegExp(`/clients/${d.clientId}$`));
  });

  test("'Open quote' opens that deal's own page", async ({ page }) => {
    const w = await open(page);
    const d = dealOf(w, "ann-inplay");
    await page.getByTestId(`row-trip-${d.rowId}`).getByRole("button", { name: d.clientName }).click();
    await page.getByTestId("link-trip-open-deal").click();
    await expect(page).toHaveURL(new RegExp(`/clients/${d.clientId}\\?holiday=quote:${d.entityId}`));
    await expect(page.getByTestId("holiday-top-bar")).toBeVisible({ timeout: 60_000 });
  });

  test("another row replaces the panel's content, and a card on the Board opens it too", async ({ page }) => {
    const w = await open(page);
    const a = dealOf(w, "ann-quote");
    const b = dealOf(w, "bea-quote");
    await page.getByTestId(`row-trip-${a.rowId}`).getByRole("button", { name: a.clientName }).click();
    await expect(page.getByTestId("panel-trip-detail")).toContainText(a.clientName);
    await page.getByTestId("button-trip-detail-close").click();
    await page.getByTestId("button-trip-layout-board").click();
    await page.getByTestId(`card-trip-${b.rowId}`).click();
    await expect(page.getByTestId("panel-trip-detail")).toContainText(b.clientName);
    await expect(page.getByTestId("fact-trip-agent")).toContainText(w.people.bea.name);
  });
});

test.describe("Trip Explorer for a person who sees only their own work", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w: TripWorld) => {
    await signIn(page, w.agency.adminEmail);
  });

  test("the homeworker has no Agent filter, Agent column, Agent grouping or 'Profit by agent' chart", async ({ page }) => {
    const w = await shared.use(page);
    await openTripExplorer(page, w.people.hana.email);
    await expect.poll(async () => (await visibleRowIds(page)).length).toBe(1);
    await openFilters(page);
    await expect(page.getByText("Agent", { exact: true })).toHaveCount(0);
    await expect(page.locator('[data-testid^="chip-trip-filter-agent-"]')).toHaveCount(0);
    await expect(page.getByTestId("chip-trip-group-agent")).toHaveCount(0);
    await expect(page.getByTestId("chip-trip-col-agent")).toHaveCount(0);
    await expect(page.getByTestId("head-trip-agent")).toHaveCount(0);
    await page.getByTestId("button-trip-layout-summary").click();
    await expect(page.getByTestId("chart-trip-status")).toBeVisible();
    await expect(page.getByTestId("chart-trip-month")).toBeVisible();
    await expect(page.getByTestId("chart-trip-destination")).toBeVisible();
    await expect(page.getByTestId("chart-trip-agent")).toHaveCount(0);
  });

  test("the owner has all four", async ({ page }) => {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    await openFilters(page);
    await expect(page.getByTestId(`chip-trip-filter-agent-${w.people.ann.id}`)).toBeVisible();
    await expect(page.getByTestId("chip-trip-group-agent")).toBeVisible();
    await expect(page.getByTestId("chip-trip-col-agent")).toBeVisible();
  });
});

test.describe("Trip Explorer: '+ n more' on the Board and the Calendar", () => {
  test("six cards per board column and four per calendar month, with the rest counted", async ({ page }) => {
    test.setTimeout(240_000);
    const world = await seedPagingWorld(page, 17);
    await openTripExplorer(page, world.agency.adminEmail);
    await page.getByTestId("tile-trip-enquiry").click();
    await layout(page, "board");
    const column = page.getByTestId("column-trip-enquiry:ACTIVE");
    await expect(column).toContainText("17 · £15.3k");
    await expect(column.locator('[data-testid^="card-trip-"]')).toHaveCount(6);
    await expect(column).toContainText("+ 11 more");

    await layout(page, "calendar");
    const month = page.getByTestId(`month-trip-${world.travel.slice(0, 7)}`);
    await expect(month).toContainText("17 trips");
    await expect(month).toContainText("£15,300");
    await expect(month.locator('[data-testid^="card-trip-"]')).toHaveCount(4);
    await expect(month).toContainText("+ 13 more");
  });
});
