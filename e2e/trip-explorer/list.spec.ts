import type { Locator, Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { addDays } from "../helpers/team";
import {
  createdWithin,
  dealOf,
  fmtDay,
  fmtMonth,
  openFilters,
  openTripExplorer,
  pounds,
  seedPagingWorld,
  seedTripWorld,
  sumOf,
  travelsInNextYear,
  travelsInPast,
  travelsWithin,
  visibleRowIds,
  type SeededDeal,
  type TripWorld,
} from "../helpers/trip-explorer";

/**
 * The list: section tiles, every filter group, price range, search, sorting, paging, grouping, the column picker, compact rows and
 * Clear all. Every expected count and total is worked out from the seeded plan (helpers/trip-explorer.ts), never read from the screen.
 * The owner of the shared world sees all 11 deals.
 */

async function expectRows(page: Page, deals: readonly SeededDeal[]): Promise<void> {
  await expect.poll(async () => (await visibleRowIds(page)).sort(), { timeout: 15_000 }).toEqual(deals.map((d) => d.rowId).sort());
}

async function expectOrder(page: Page, deals: readonly SeededDeal[]): Promise<void> {
  await expect.poll(async () => visibleRowIds(page), { timeout: 15_000 }).toEqual(deals.map((d) => d.rowId));
}

const chip = (page: Page, group: string, value: string): Locator => page.getByTestId(`chip-trip-filter-${group}-${value}`);

test.describe("Trip Explorer list (owner of a seeded agency)", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w: TripWorld) => {
    await signIn(page, w.agency.adminEmail);
  });

  async function open(page: Page): Promise<TripWorld> {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    return w;
  }

  test("the four section tiles show the count, and the price and profit of each kind", async ({ page }) => {
    const w = await open(page);
    const by = (kind: string) => w.deals.filter((d) => d.kind === kind);
    const all = sumOf(w.deals);
    await expect(page.getByTestId("tile-trip-all")).toContainText(String(all.count));
    await expect(page.getByTestId("tile-trip-all")).toContainText(`${pounds(all.price)} · ${pounds(all.profit)} profit`);
    const enq = sumOf(by("enquiry"));
    await expect(page.getByTestId("tile-trip-enquiry")).toContainText(String(enq.count));
    await expect(page.getByTestId("tile-trip-enquiry")).toContainText(`${pounds(enq.price)} in budgets`);
    for (const kind of ["quote", "booking"] as const) {
      const s = sumOf(by(kind));
      await expect(page.getByTestId(`tile-trip-${kind}`)).toContainText(String(s.count));
      await expect(page.getByTestId(`tile-trip-${kind}`)).toContainText(`${pounds(s.price)} · ${pounds(s.profit)} profit`);
    }
    // "What you're looking at" carries the totals of everything the filters match.
    await expect(page.getByTestId("glance-trip-results")).toContainText(String(all.count));
    await expect(page.getByTestId("glance-trip-price")).toContainText(pounds(all.price));
    await expect(page.getByTestId("glance-trip-profit")).toContainText(pounds(all.profit));
    await expect(page.getByTestId("glance-trip-average")).toContainText(pounds(all.price / all.count));
    await expect(page.getByTestId("glance-trip-guests")).toContainText(String(all.guests));
  });

  test("a section tile narrows the table to that kind and keeps the other tiles' counts", async ({ page }) => {
    const w = await open(page);
    for (const kind of ["enquiry", "quote", "booking"] as const) {
      await page.getByTestId(`tile-trip-${kind}`).click();
      await expect(page.getByTestId(`tile-trip-${kind}`)).toHaveAttribute("aria-selected", "true");
      await expectRows(page, w.deals.filter((d) => d.kind === kind));
      // The tiles ignore the kind: every one still shows its own count.
      await expect(page.getByTestId("tile-trip-all")).toContainText(String(w.deals.length));
      await expect(page.getByTestId("glance-trip-results")).toContainText(String(w.deals.filter((d) => d.kind === kind).length));
    }
    await page.getByTestId("tile-trip-all").click();
    await expectRows(page, w.deals);
  });

  test("stored-status chips filter the rows, and the tiles keep counting every status", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    const total = w.deals.length;

    await chip(page, "status", "booked").click();
    await expectRows(page, w.deals.filter((d) => d.status === "booking:BOOKED"));
    await expect(page.getByTestId("text-trip-filter-count")).toHaveText("1");
    // The tile for everything still reads the full count (tiles ignore status chips).
    await expect(page.getByTestId("tile-trip-all")).toContainText(String(total));
    await chip(page, "status", "booked").click();

    // "Lost" is one chip standing for the lost enquiry, quote and booking: here only a quote is lost.
    await chip(page, "status", "lost").click();
    await expectRows(page, w.deals.filter((d) => d.status.endsWith(":lost") || d.status.endsWith(":LOST")));
    await chip(page, "status", "lost").click();

    await chip(page, "status", "quoted").click();
    await chip(page, "status", "in-play").click();
    await expectRows(page, w.deals.filter((d) => d.status === "quote:quoted" || d.status === "quote:in_play"));
    await expect(page.getByTestId("text-trip-filter-count")).toHaveText("2");

    // Statuses with nothing behind them still filter (to nothing) rather than being hidden.
    await chip(page, "status", "quoted").click();
    await chip(page, "status", "in-play").click();
    await chip(page, "status", "archived").click();
    await expect(page.getByTestId("state-trip-empty")).toBeVisible();
  });

  test("the Agent filter shows each agent's own deals", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "agent", w.people.bea.id).click();
    await expectRows(page, w.deals.filter((d) => d.who === "bea"));
    await chip(page, "agent", w.people.hana.id).click();
    await expectRows(page, w.deals.filter((d) => d.who === "bea" || d.who === "hana"));
    await expect(page.getByTestId("text-trip-filter-count")).toHaveText("2");
  });

  test("the Travel date filter: next 30 days, next 3 months, next calendar year, already travelled", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "travel", "next30").click();
    await expectRows(page, travelsWithin(w.deals, w.today, 0, 29));
    await chip(page, "travel", "next90").click();
    await expectRows(page, travelsWithin(w.deals, w.today, 0, 89));
    await chip(page, "travel", "nextYear").click();
    await expectRows(page, travelsInNextYear(w.deals, w.today));
    await expect(chip(page, "travel", "nextYear")).toHaveText(`In ${Number(w.today.slice(0, 4)) + 1}`);
    await chip(page, "travel", "past").click();
    await expectRows(page, travelsInPast(w.deals, w.today));
    await expect(page.getByTestId(`row-trip-${dealOf(w, "bea-past").rowId}`)).toBeVisible();
    await chip(page, "travel", "any").click();
    await expectRows(page, w.deals);
  });

  test("From above To is refused with a message under the price boxes and nothing is sent", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await page.getByTestId("input-trip-price-min").fill("5000");
    await page.getByTestId("input-trip-price-min").press("Enter");
    await expectRows(page, w.deals.filter((d) => d.price >= 5000));
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v2/trip-explorer/") && r.method() === "GET") sent.push(r.url());
    });
    await page.getByTestId("input-trip-price-max").fill("100");
    await page.getByTestId("input-trip-price-max").press("Enter");
    await expect(page.getByTestId("text-trip-price-error")).toHaveText("From must not be more than To.");
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
    await expect(page.getByTestId("input-trip-price-max")).toHaveValue("");
    await expectRows(page, w.deals.filter((d) => d.price >= 5000));
    // A valid range clears the message and applies.
    await page.getByTestId("input-trip-price-max").fill("9000");
    await page.getByTestId("input-trip-price-max").press("Enter");
    await expect(page.getByTestId("text-trip-price-error")).toHaveCount(0);
    await expectRows(page, w.deals.filter((d) => d.price >= 5000 && d.price <= 9000));
  });

  test("a status reads plain 'Lost' under one kind and 'Lost (quote)' under Everything", async ({ page }) => {
    await open(page);
    await page.getByTestId("chip-trip-group-status").click();
    await expect(page.getByRole("rowheader").filter({ hasText: /^Lost \(quote\)/ })).toHaveCount(1);
    await page.getByTestId("tile-trip-quote").click();
    await expect(page.getByRole("rowheader").filter({ hasText: /^Lost/ })).toHaveCount(1);
    await expect(page.getByRole("rowheader").filter({ hasText: "(quote)" })).toHaveCount(0);
  });

  test("the Created filter: today, last 7 days, this month, last 3 months", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "created", "today").click();
    await expectRows(page, createdWithin(w.deals, 0));
    await chip(page, "created", "last7").click();
    await expectRows(page, createdWithin(w.deals, 6));
    await chip(page, "created", "last90").click();
    await expectRows(page, createdWithin(w.deals, 89));
    await chip(page, "created", "thisMonth").click();
    const monthStart = `${w.today.slice(0, 7)}-01`;
    await expectRows(page, w.deals.filter((d) => addDays(w.today, -(d.createdDaysAgo ?? 0)) >= monthStart));
  });

  test("the Guests filter: 1 to 2, 3 to 4, 5 or more", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    const guests = (d: SeededDeal) => d.adults + d.children;
    await chip(page, "guests", "1-2").click();
    await expectRows(page, w.deals.filter((d) => guests(d) <= 2));
    await chip(page, "guests", "3-4").click();
    await expectRows(page, w.deals.filter((d) => guests(d) >= 3 && guests(d) <= 4));
    await chip(page, "guests", "5+").click();
    await expectRows(page, w.deals.filter((d) => guests(d) >= 5));
  });

  test("the Destination filter lists the destinations in scope and filters by them", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "destination", "tenerife").click();
    await expectRows(page, w.deals.filter((d) => d.destination === "Tenerife"));
    await chip(page, "destination", "tenerife").click();
    await chip(page, "destination", "majorca").click();
    await expectRows(page, w.deals.filter((d) => d.destination === "Majorca"));
    // Two destinations are an OR.
    await chip(page, "destination", "tenerife").click();
    await expectRows(page, w.deals.filter((d) => d.destination !== null));
  });

  test("the Came in by filter", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "source", "FACEBOOK").click();
    await expectRows(page, w.deals.filter((d) => d.source === "FACEBOOK"));
    await chip(page, "source", "WHATSAPP").click();
    await expectRows(page, w.deals.filter((d) => d.source === "FACEBOOK" || d.source === "WHATSAPP"));
    await chip(page, "source", "FACEBOOK").click();
    await chip(page, "source", "WHATSAPP").click();
    await chip(page, "source", "PHONE_ENQUIRY").click();
    await expectRows(page, w.deals.filter((d) => d.source === "PHONE_ENQUIRY"));
  });

  test("the price range is inclusive at both ends, and filters can be combined", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await page.getByTestId("input-trip-price-min").fill("4000");
    await page.getByTestId("input-trip-price-min").press("Enter");
    await expectRows(page, w.deals.filter((d) => d.price >= 4000));
    await page.getByTestId("input-trip-price-max").fill("6000");
    await page.getByTestId("input-trip-price-max").press("Enter");
    await expectRows(page, w.deals.filter((d) => d.price >= 4000 && d.price <= 6000));
    await expect(page.getByTestId("text-trip-filter-count")).toHaveText("2");
    // Combined with another group the two are an AND.
    await chip(page, "source", "SHOP").click();
    await expectRows(page, w.deals.filter((d) => d.price >= 4000 && d.price <= 6000 && d.source === "SHOP"));
  });

  test("search finds a client, a title, a booking reference and a destination, and treats % and _ as plain text", async ({ page }) => {
    const w = await open(page);
    const search = page.getByTestId("input-trip-search");
    const annQuote = dealOf(w, "ann-quote");
    await search.fill(annQuote.clientName);
    await expectRows(page, [annQuote]);
    await search.fill(dealOf(w, "bea-enq").title);
    await expectRows(page, [dealOf(w, "bea-enq")]);
    const booked = dealOf(w, "bea-book");
    await search.fill(booked.reference ?? "");
    await expectRows(page, [booked]);
    await search.fill("tenerife");
    await expectRows(page, w.deals.filter((d) => d.destination === "Tenerife"));
    // A part of the unique tag matches every deal of the world (title and client both carry it).
    await search.fill(w.tag);
    await expectRows(page, w.deals);
    for (const wildcard of ["%", "_", "%%%"]) {
      await search.fill(wildcard);
      await expect(page.getByTestId("state-trip-empty"), `search "${wildcard}"`).toBeVisible();
    }
  });

  test("clicking a column heading sorts by it: aria-sort follows, the first click goes the natural way, the second reverses", async ({ page }) => {
    const w = await open(page);
    const header = (key: string) => page.getByTestId(`head-trip-${key}`).locator("xpath=..");
    // Default: newest first.
    await expect(header("created")).toHaveAttribute("aria-sort", "descending");

    await page.getByTestId("head-trip-price").click();
    await expect(header("price")).toHaveAttribute("aria-sort", "descending");
    await expect(header("created")).toHaveAttribute("aria-sort", "none");
    await expectOrder(page, [...w.deals].sort((a, b) => b.price - a.price));
    await page.getByTestId("head-trip-price").click();
    await expect(header("price")).toHaveAttribute("aria-sort", "ascending");
    await expectOrder(page, [...w.deals].sort((a, b) => a.price - b.price));

    // Text columns start A to Z.
    await page.getByTestId("head-trip-client").click();
    await expect(header("client")).toHaveAttribute("aria-sort", "ascending");
    await expectOrder(page, [...w.deals].sort((a, b) => a.clientName.toLowerCase().localeCompare(b.clientName.toLowerCase(), "en")));

    // Travel date, soonest first on the second click (the first goes latest first).
    await page.getByTestId("head-trip-travel").click();
    await page.getByTestId("head-trip-travel").click();
    await expect(header("travel")).toHaveAttribute("aria-sort", "ascending");
    await expectOrder(page, [...w.deals].sort((a, b) => (a.travelDate ?? "").localeCompare(b.travelDate ?? "")));
  });

  test("sorting by profit puts the enquiries (no profit) last in both directions", async ({ page }) => {
    const w = await open(page);
    const withProfit = w.deals.filter((d) => d.profit !== null);
    const without = w.deals.filter((d) => d.profit === null);
    await page.getByTestId("head-trip-profit").click();
    await expect.poll(async () => (await visibleRowIds(page)).slice(0, withProfit.length)).toEqual([...withProfit].sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0)).map((d) => d.rowId));
    expect((await visibleRowIds(page)).slice(withProfit.length).sort()).toEqual(without.map((d) => d.rowId).sort());
    await page.getByTestId("head-trip-profit").click();
    await expect.poll(async () => (await visibleRowIds(page)).slice(0, withProfit.length)).toEqual([...withProfit].sort((a, b) => (a.profit ?? 0) - (b.profit ?? 0)).map((d) => d.rowId));
    expect((await visibleRowIds(page)).slice(withProfit.length).sort()).toEqual(without.map((d) => d.rowId).sort());
  });

  test("Group by Type puts a header row over each kind with its count, price and profit", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("chip-trip-group-kind").click();
    await expect(page.getByTestId("chip-trip-group-kind")).toHaveAttribute("aria-pressed", "true");
    // The headers are read once the grouped answer is in (until then the table briefly shows the old order under placeholder headers).
    await expect(page.getByRole("rowheader")).toHaveCount(3);
    await expect(page.getByRole("rowheader").filter({ hasText: "6 items" })).toHaveCount(1);
    const expected: Array<[string, SeededDeal[]]> = [
      ["Enquiries", w.deals.filter((d) => d.kind === "enquiry")],
      ["Quotes", w.deals.filter((d) => d.kind === "quote")],
      ["Bookings", w.deals.filter((d) => d.kind === "booking")],
    ];
    for (const [label, deals] of expected) {
      const s = sumOf(deals);
      const header = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${label}`) }) });
      await expect(header).toContainText(`${s.count} items`);
      await expect(header).toContainText(`${pounds(s.price)} · ${pounds(s.profit)} profit`);
    }
    await expect(page.getByRole("rowheader")).toHaveCount(3);
    // Rows are contiguous per group, in the order of the headers.
    await expect.poll(async () => (await visibleRowIds(page)).map((id) => id.split(":")[0])).toEqual([
      ...Array(3).fill("enquiry"),
      ...Array(6).fill("quote"),
      ...Array(2).fill("booking"),
    ]);
    // None puts the table back to one list.
    await page.getByTestId("chip-trip-group-none").click();
    await expect(page.getByRole("rowheader")).toHaveCount(0);
  });

  test("Group by Status, Agent, Travel month and Destination", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("chip-trip-group-status").click();
    await expect(page.getByRole("rowheader")).toHaveCount(5);
    await expect(page.getByRole("rowheader").filter({ hasText: "4 items" })).toHaveCount(1);
    const statusGroups: Array<[RegExp, string]> = [
      [/^Quoted/, "quote:quoted"],
      [/^Active/, "enquiry:ACTIVE"],
      [/^Booked/, "booking:BOOKED"],
      [/^In play/, "quote:in_play"],
      [/^Lost/, "quote:lost"],
    ];
    for (const [name, status] of statusGroups) {
      const s = sumOf(w.deals.filter((d) => d.status === status));
      const header = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
      await expect(header).toContainText(`${s.count} item`);
      await expect(header).toContainText(`${pounds(s.price)} · ${pounds(s.profit)} profit`);
    }
    await expect(page.getByRole("rowheader")).toHaveCount(statusGroups.length);

    await page.getByTestId("chip-trip-group-agent").click();
    await expect(page.getByRole("rowheader")).toHaveCount(4);
    await expect(page.getByRole("rowheader").filter({ hasText: "5 items" })).toHaveCount(1);
    for (const who of ["ann", "bea", "sam", "hana"] as const) {
      const s = sumOf(w.deals.filter((d) => d.who === who));
      const header = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${w.people[who].name}`) }) });
      await expect(header).toContainText(`${s.count} item`);
      await expect(header).toContainText(`${pounds(s.price)} · ${pounds(s.profit)} profit`);
    }

    const months = [...new Set(w.deals.map((d) => d.travelDate?.slice(0, 7)).filter((m): m is string => Boolean(m)))];
    await page.getByTestId("chip-trip-group-month").click();
    await expect(page.getByRole("rowheader")).toHaveCount(months.length);
    for (const month of months) {
      const s = sumOf(w.deals.filter((d) => d.travelDate?.startsWith(month)));
      const header = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${fmtMonth(month)}`) }) });
      await expect(header).toContainText(`${s.count} item`);
      await expect(header).toContainText(pounds(s.price));
    }
    await expect(page.getByRole("rowheader")).toHaveCount(months.length);

    await page.getByTestId("chip-trip-group-destination").click();
    await expect(page.getByRole("rowheader")).toHaveCount(3);
    const maj = sumOf(w.deals.filter((d) => d.destination === "Majorca"));
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^Majorca/ }) })).toContainText(`${maj.count} items`);
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^Tenerife/ }) })).toContainText("1 item");
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^No destination/ }) })).toContainText("1 item");
  });

  test("the column picker adds and removes columns, and the choice survives a reload", async ({ page }) => {
    const w = await open(page);
    for (const key of ["client", "title", "status", "travel", "guests", "price", "profit", "created"]) await expect(page.getByTestId(`head-trip-${key}`)).toBeVisible();
    await expect(page.getByTestId("head-trip-agent")).toHaveCount(0);
    // The client column cannot be switched off.
    await expect(page.getByTestId("chip-trip-col-client")).toHaveCount(0);

    await page.getByTestId("chip-trip-col-profit").click();
    await expect(page.getByTestId("head-trip-profit")).toHaveCount(0);
    await expect(page.getByTestId("chip-trip-col-profit")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("chip-trip-col-agent").click();
    await page.getByTestId("chip-trip-col-margin").click();
    await page.getByTestId("chip-trip-col-source").click();
    await page.getByTestId("chip-trip-col-kind").click();
    const row = page.getByTestId(`row-trip-${dealOf(w, "ann-quote").rowId}`);
    await expect(row).toContainText(w.people.ann.name);
    await expect(row).toContainText("10%");
    await expect(row).toContainText("Facebook");
    await expect(row).toContainText("Quote");

    await page.reload();
    await expect(page.getByTestId("table-trip")).toBeVisible();
    await expect(page.getByTestId("head-trip-agent")).toBeVisible();
    await expect(page.getByTestId("head-trip-profit")).toHaveCount(0);
  });

  test("compact rows make the rows shorter, and the choice survives a reload", async ({ page }) => {
    const w = await open(page);
    const row = page.getByTestId(`row-trip-${dealOf(w, "ann-quote").rowId}`);
    const roomy = (await row.boundingBox())?.height ?? 0;
    await expect(page.getByTestId("button-trip-dense")).toHaveText("Compact rows");
    await page.getByTestId("button-trip-dense").click();
    await expect(page.getByTestId("button-trip-dense")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("button-trip-dense")).toHaveText("Roomy rows");
    await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBeLessThan(roomy);
    await page.reload();
    await expect(page.getByTestId("table-trip")).toBeVisible();
    await expect(page.getByTestId("button-trip-dense")).toHaveAttribute("aria-pressed", "true");
  });

  test("Clear all resets the search and every filter (the chosen section tile stays)", async ({ page }) => {
    const w = await open(page);
    await expect(page.getByTestId("button-trip-clear")).toHaveCount(0);
    await openFilters(page);
    await chip(page, "source", "SHOP").click();
    await chip(page, "guests", "1-2").click();
    await page.getByTestId("input-trip-search").fill(w.tag);
    await expect(page.getByTestId("text-trip-filter-count")).toHaveText("2");
    await page.getByTestId("tile-trip-quote").click();
    // Wait for the typed search to be applied (it is committed 300 ms after the last key), then clear.
    await expectRows(page, w.deals.filter((d) => d.kind === "quote" && d.source === "SHOP" && d.adults + d.children <= 2));
    await page.getByTestId("button-trip-clear").click();
    await expect(page.getByTestId("input-trip-search")).toHaveValue("");
    await expect(page.getByTestId("text-trip-filter-count")).toHaveCount(0);
    await expect(page.getByTestId("button-trip-clear")).toHaveCount(0);
    await expectRows(page, w.deals.filter((d) => d.kind === "quote"));
    await expect(page.getByTestId("tile-trip-quote")).toHaveAttribute("aria-selected", "true");
  });

  test("Clear all straight after typing still clears the search: nothing typed in the last 300 ms comes back", async ({ page }) => {
    const w = await open(page);
    await openFilters(page);
    await chip(page, "source", "SHOP").click();
    await page.getByTestId("input-trip-search").fill(w.tag);
    await page.getByTestId("button-trip-clear").click();
    await expect(page.getByTestId("input-trip-search")).toHaveValue("");
    // The debounce window passes: the cleared state holds and the table shows every deal again.
    await page.waitForTimeout(600);
    await expect(page.getByTestId("input-trip-search")).toHaveValue("");
    await expectRows(page, w.deals);
  });

  test("a day on screen is written 'd Mon yy' and a booking shows its reference before the title", async ({ page }) => {
    const w = await open(page);
    const book = dealOf(w, "ann-book");
    const row = page.getByTestId(`row-trip-${book.rowId}`);
    await expect(row).toContainText(fmtDay(book.travelDate ?? ""));
    await expect(row).toContainText(`${book.reference} · ${book.title}`);
    await expect(row).toContainText("in 10 days");
    await expect(row).toContainText("2 adults, 2 children");
    await expect(row).toContainText(pounds(book.price));
    await expect(row).toContainText(pounds(book.profit ?? 0));
  });
});

test.describe("Trip Explorer paging", () => {
  test("17 rows page as 15 + 2, the footer text and buttons follow, and a ticked row stays ticked on the next page", async ({ page }) => {
    test.setTimeout(240_000);
    const world = await seedPagingWorld(page, 17);
    await openTripExplorer(page, world.agency.adminEmail);
    await expect(page.getByTestId("text-trip-page")).toHaveText("Showing 1 to 15 of 17");
    await expect(page.getByTestId("button-trip-prev")).toBeDisabled();
    await expect(page.locator('[data-testid^="row-trip-"]')).toHaveCount(15);
    // Newest first: the 17th enquiry leads, the 3rd is the last of page 1.
    const first = page.locator('[data-testid^="row-trip-"]').first();
    await expect(first).toContainText(world.clientNames[16]);

    await page.locator('[data-testid^="check-trip-enquiry"]').first().check();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("1 selected");

    await page.getByTestId("button-trip-next").click();
    await expect(page.getByTestId("text-trip-page")).toHaveText("Showing 16 to 17 of 17");
    await expect(page.locator('[data-testid^="row-trip-"]')).toHaveCount(2);
    await expect(page.getByTestId("button-trip-next")).toBeDisabled();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("1 selected");
    await page.locator('[data-testid^="check-trip-enquiry"]').first().check();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("2 selected");

    await page.getByTestId("button-trip-prev").click();
    await expect(page.getByTestId("text-trip-page")).toHaveText("Showing 1 to 15 of 17");
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("2 selected");
    // A new filter goes back to page 1.
    await page.getByTestId("button-trip-next").click();
    await page.getByTestId("input-trip-search").fill("Pg0");
    await expect(page.getByTestId("text-trip-page")).toHaveText("Showing 1 to 9 of 9");
  });

  test("grouped by status the table still pages, and each page starts with its group header", async ({ page }) => {
    test.setTimeout(240_000);
    const world = await seedPagingWorld(page, 17);
    await openTripExplorer(page, world.agency.adminEmail);
    await page.getByTestId("chip-trip-group-status").click();
    await expect(page.getByRole("rowheader")).toHaveCount(1);
    await expect(page.getByRole("rowheader")).toContainText("17 items");
    await page.getByTestId("button-trip-next").click();
    await expect(page.getByTestId("text-trip-page")).toHaveText("Showing 16 to 17 of 17");
    // The group is split over two pages: its header is shown again at the top of page 2, still with the full count.
    await expect(page.getByRole("rowheader")).toHaveCount(1);
    await expect(page.getByRole("rowheader")).toContainText("17 items");
  });
});
