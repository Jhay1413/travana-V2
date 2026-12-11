import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import {
  createdWithin,
  dealOf,
  openFilters,
  openTripExplorer,
  seedTripWorld,
  TE_API,
  travelsWithin,
  visibleRowIds,
  type SeededDeal,
  type TripWorld,
} from "../helpers/trip-explorer";

/**
 * Saved views (private to the person, kept in the database), the built-in presets, and the CSV export (everything filtered, or only
 * the ticked rows). Nothing here sends anything: the export is a file download.
 */

async function expectRows(page: Page, deals: readonly SeededDeal[]): Promise<void> {
  await expect.poll(async () => (await visibleRowIds(page)).sort(), { timeout: 15_000 }).toEqual(deals.map((d) => d.rowId).sort());
}

/** Clicks and captures the file. The BOM is kept so the test can check for it. */
async function download(page: Page, testId: string): Promise<{ file: Download; text: string }> {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId(testId).click()]);
  const path = await file.path();
  return { file, text: await readFile(path, "utf8") };
}

/** CSV lines without the BOM. */
function lines(text: string): string[] {
  return text.replace(/^﻿/, "").split("\r\n").filter((l) => l !== "");
}

test.describe("Trip Explorer presets and export (owner of a seeded agency)", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w: TripWorld) => {
    await signIn(page, w.agency.adminEmail);
  });

  async function open(page: Page): Promise<TripWorld> {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    return w;
  }

  test("the Views row starts with the five built-in presets, 'All' pressed", async ({ page }) => {
    await open(page);
    const labels: Array<[string, string]> = [
      ["all", "All"],
      ["dep30", "Departing in 30 days"],
      ["week", "Created this week"],
      ["high", "High value £5k+"],
      ["open", "Open quotes"],
    ];
    for (const [id, label] of labels) await expect(page.getByTestId(`chip-trip-view-${id}`)).toHaveText(label);
    await expect(page.getByTestId("chip-trip-view-all")).toHaveAttribute("aria-pressed", "true");
    // The three presets of the design that needed inferred statuses are not offered.
    for (const gone of ["Needs action", "Balances due", "Quotes waiting"]) await expect(page.getByRole("button", { name: gone })).toHaveCount(0);
  });

  test("each preset applies its own filters", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("chip-trip-view-dep30").click();
    await expectRows(page, travelsWithin(w.deals.filter((d) => d.kind === "booking"), w.today, 0, 30));
    await expect(page.getByTestId("chip-trip-view-dep30")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("tile-trip-booking")).toHaveAttribute("aria-selected", "true");

    await page.getByTestId("chip-trip-view-week").click();
    await expectRows(page, createdWithin(w.deals, 7));
    await expect(page.getByTestId("chip-trip-view-week")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("chip-trip-view-dep30")).toHaveAttribute("aria-pressed", "false");

    await page.getByTestId("chip-trip-view-high").click();
    await expectRows(page, w.deals.filter((d) => d.price >= 5000));
    await openFilters(page);
    await expect(page.getByTestId("input-trip-price-min")).toHaveValue("5000");

    await page.getByTestId("chip-trip-view-open").click();
    await expectRows(page, w.deals.filter((d) => d.status === "quote:quoted" || d.status === "quote:in_play"));
    await expect(page.getByTestId("tile-trip-quote")).toHaveAttribute("aria-selected", "true");

    await page.getByTestId("chip-trip-view-all").click();
    await expectRows(page, w.deals);
    await expect(page.getByTestId("chip-trip-view-all")).toHaveAttribute("aria-pressed", "true");
  });

  test("Export CSV downloads everything the filters match: BOM, header, one line per row, today's date in the file name", async ({ page }) => {
    const w = await open(page);
    const { file, text } = await download(page, "button-trip-export");
    expect(file.suggestedFilename()).toBe(`trip-explorer-${w.today}.csv`);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const rows = lines(text);
    expect(rows[0]).toBe("Client,Trip,Status,Travel date,Guests,Price,Profit,Created");
    expect(rows).toHaveLength(1 + w.deals.length);
    for (const d of w.deals) expect(rows.some((r) => r.startsWith(d.clientName) && r.includes(d.kind === "booking" ? `${d.reference} · ${d.title}` : d.title)), d.key).toBe(true);
    // A booking line: status label, travel date as ISO, guests, price and profit with pence.
    const book = dealOf(w, "ann-book");
    const line = rows.find((r) => r.startsWith(book.clientName)) ?? "";
    expect(line).toContain(`,Booked,${book.travelDate},4,8000.00,800.00,${w.today}`);
    // An enquiry has no profit: the cell is empty.
    const enq = dealOf(w, "ann-enq");
    expect(rows.find((r) => r.startsWith(enq.clientName))).toContain(",3000.00,,");
    await expect(page.getByTestId("text-trip-status")).toHaveText(`CSV with ${w.deals.length} rows downloaded.`);
    // The status line lives in a live region that stays on the page (empty before, filled now) so screen readers announce it.
    await expect(page.locator('[role="status"]:has([data-testid="text-trip-status"])')).toHaveCount(1);
  });

  test("the status region is on the page before there is any message", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("page-trip-explorer").locator('[role="status"]:not([data-testid])')).toHaveCount(1);
    await expect(page.getByTestId("text-trip-status")).toHaveCount(0);
  });

  test("the export follows the filters and the chosen columns", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("tile-trip-booking").click();
    await expectRows(page, w.deals.filter((d) => d.kind === "booking"));
    await page.getByTestId("chip-trip-col-agent").click();
    await page.getByTestId("chip-trip-col-margin").click();
    await page.getByTestId("chip-trip-col-profit").click();
    const { text } = await download(page, "button-trip-export");
    const rows = lines(text);
    expect(rows[0]).toBe("Client,Trip,Status,Travel date,Guests,Price,Created,Agent,Margin %");
    expect(rows).toHaveLength(3);
    const book = dealOf(w, "ann-book");
    expect(rows.find((r) => r.startsWith(book.clientName))).toContain(`,${w.people.ann.name},10.0`);
    await expect(page.getByTestId("text-trip-status")).toHaveText("CSV with 2 rows downloaded.");
  });

  test("Export selected holds only the ticked rows", async ({ page }) => {
    const w = await open(page);
    const a = dealOf(w, "ann-quote");
    const b = dealOf(w, "bea-book");
    await expect(page.getByTestId("bar-trip-bulk")).toHaveCount(0);
    await page.getByTestId(`check-trip-${a.rowId}`).check();
    await page.getByTestId(`check-trip-${b.rowId}`).check();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("2 selected");
    const { file, text } = await download(page, "button-trip-export-selected");
    expect(file.suggestedFilename()).toMatch(/^trip-explorer-\d{4}-\d{2}-\d{2}\.csv$/);
    const rows = lines(text);
    expect(rows).toHaveLength(3);
    const names = rows.slice(1).map((r) => r.split(",")[0]).sort();
    expect(names).toEqual([a.clientName, b.clientName].sort());
    await expect(page.getByTestId("text-trip-status")).toHaveText("CSV with 2 rows downloaded.");
    // Clear drops the selection and the bar.
    await page.getByTestId("button-trip-clear-selection").click();
    await expect(page.getByTestId("bar-trip-bulk")).toHaveCount(0);
    await expect(page.getByTestId(`check-trip-${a.rowId}`)).not.toBeChecked();
  });

  test("Export selected is sent as a POST with the ids in the body, and the message uses the server's row count", async ({ page }) => {
    const w = await open(page);
    const a = dealOf(w, "ann-quote");
    const b = dealOf(w, "bea-book");
    await page.getByTestId(`check-trip-${a.rowId}`).check();
    await page.getByTestId(`check-trip-${b.rowId}`).check();
    const [request] = await Promise.all([
      page.waitForRequest((r) => r.url().includes(`${TE_API}/export`)),
      download(page, "button-trip-export-selected"),
    ]);
    expect(request.method()).toBe("POST");
    expect(request.url()).not.toContain("ids=");
    expect((request.postDataJSON() as { ids: string[] }).ids.sort()).toEqual([a.rowId, b.rowId].sort());
    await expect(page.getByTestId("text-trip-status")).toHaveText("CSV with 2 rows downloaded.");
  });

  test("POST /export: a selection ignores the filters, reports the rows written and says whether the cap cut the file", async ({ page }) => {
    const w = await shared.use(page);
    await expectLoginOk(page.request, w.agency.adminEmail);
    const a = dealOf(w, "ann-quote");
    const b = dealOf(w, "bea-book");
    // The filters ask for enquiries only; the ticked rows are a quote and a booking: the selection wins.
    const res = await page.request.post(`${TE_API}/export`, {
      data: { filters: { kind: "enquiry" }, sort: "client", dir: "asc", columns: ["client", "title"], ids: [a.rowId, b.rowId] },
    });
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["x-trip-rows"]).toBe("2");
    expect(res.headers()["x-trip-truncated"]).toBe("0");
    const body = (await res.text()).replace(/^﻿/, "");
    expect(body).toContain(a.clientName);
    expect(body).toContain(b.clientName);
    // With no ids the filters apply.
    const filtered = await page.request.post(`${TE_API}/export`, { data: { filters: { kind: "booking" }, columns: ["client"] } });
    expect(filtered.headers()["x-trip-rows"]).toBe(String(w.deals.filter((d) => d.kind === "booking").length));
    // Someone else's row stays out of reach, and bad input is refused.
    await expectLoginOk(page.request, w.people.ann.email);
    const scoped = await page.request.post(`${TE_API}/export`, { data: { columns: ["client"], ids: [dealOf(w, "sam-quote").rowId] } });
    expect(scoped.headers()["x-trip-rows"]).toBe("0");
    expect((await page.request.post(`${TE_API}/export`, { data: { columns: ["password"] } })).status()).toBe(400);
    expect((await page.request.post(`${TE_API}/export`, { data: { ids: ["quote:1; DROP"] } })).status()).toBe(400);
  });

  test("a preset picked straight after typing replaces the typed text: it does not come back", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("input-trip-search").fill(w.tag);
    await page.getByTestId("chip-trip-view-open").click();
    await expect(page.getByTestId("input-trip-search")).toHaveValue("");
    await page.waitForTimeout(600);
    await expect(page.getByTestId("input-trip-search")).toHaveValue("");
    await expect(page.getByTestId("chip-trip-view-open")).toHaveAttribute("aria-pressed", "true");
  });

  test("'Select all on this page' ticks every row and the bar counts them", async ({ page }) => {
    const w = await open(page);
    await page.getByTestId("check-trip-all").check();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText(`${w.deals.length} selected`);
    await page.getByTestId("check-trip-all").uncheck();
    await expect(page.getByTestId("bar-trip-bulk")).toHaveCount(0);
  });

  test("the export endpoint only ever holds the caller's own scope, even when asked for another shop's row by id", async ({ page }) => {
    const w = await shared.use(page);
    const sam = dealOf(w, "sam-quote");
    const ann = dealOf(w, "ann-quote");
    await expectLoginOk(page.request, w.people.ann.email);
    const res = await page.request.get(`${TE_API}/export?columns=client,title&ids=${encodeURIComponent(`${sam.rowId},${ann.rowId}`)}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["content-disposition"]).toContain(`trip-explorer-${w.today}.csv`);
    const body = (await res.text()).replace(/^﻿/, "");
    expect(body).toContain(ann.clientName);
    expect(body).not.toContain(sam.clientName);
    expect(body).not.toContain(w.foreign.clientName);
    // Bad column names are refused.
    expect((await page.request.get(`${TE_API}/export?columns=password`)).status()).toBe(400);
  });
});

test.describe("Trip Explorer saved views", () => {
  test("Save this view adds a chip, it survives a reload, applies its filters when clicked, and can be removed", async ({ page }) => {
    test.setTimeout(240_000);
    const w = await seedTripWorld(page, ["ann-quote", "ann-inplay", "ann-book", "bea-quote"]);
    await openTripExplorer(page, w.agency.adminEmail);
    // A view: quotes of £3,000 and over.
    await page.getByTestId("tile-trip-quote").click();
    await openFilters(page);
    await page.getByTestId("input-trip-price-min").fill("3000");
    await page.getByTestId("input-trip-price-min").press("Enter");
    const wanted = w.deals.filter((d) => d.kind === "quote" && d.price >= 3000);
    await expect.poll(async () => (await visibleRowIds(page)).sort()).toEqual(wanted.map((d) => d.rowId).sort());

    await page.getByTestId("button-trip-save-view").click();
    await expect(page.getByTestId("text-trip-status")).toHaveText("View saved as “My view 1”. It’s in the Views row.");
    const chip = page.getByRole("button", { name: "My view 1", exact: true });
    await expect(chip).toBeVisible();
    // The new view is the one in force: its chip is pressed.
    await expect(chip).toHaveAttribute("aria-pressed", "true");

    // A second save names itself "My view 2".
    await page.getByTestId("button-trip-save-view").click();
    await expect(page.getByTestId("text-trip-status")).toContainText("My view 2");
    await expect(page.getByRole("button", { name: "My view 2", exact: true })).toBeVisible();

    // It is stored for the person: a fresh page load still has both.
    await page.reload();
    await expect(page.getByTestId("table-trip")).toBeVisible();
    await expect(page.getByRole("button", { name: "My view 1", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "My view 2", exact: true })).toBeVisible();
    await expect(page.getByTestId("chip-trip-view-all")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await visibleRowIds(page)).length).toBe(w.deals.length);

    // Clicking the view brings its filters back.
    await page.getByRole("button", { name: "My view 1", exact: true }).click();
    await expect.poll(async () => (await visibleRowIds(page)).sort()).toEqual(wanted.map((d) => d.rowId).sort());
    await expect(page.getByTestId("tile-trip-quote")).toHaveAttribute("aria-selected", "true");
    await openFilters(page);
    await expect(page.getByTestId("input-trip-price-min")).toHaveValue("3000");

    // Only the person's own: the shop manager sees none of them.
    const mine = await dataOf<Array<{ id: string; name: string }>>(await page.request.get(`${TE_API}/views`));
    expect(mine.map((v) => v.name).sort()).toEqual(["My view 1", "My view 2"]);
    await page.getByRole("button", { name: "Remove view My view 2" }).click();
    await expect(page.getByRole("button", { name: "My view 2", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "My view 1", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "My view 2", exact: true })).toHaveCount(0);
    await expectLoginOk(page.request, w.managerEmail);
    expect(await dataOf<unknown[]>(await page.request.get(`${TE_API}/views`))).toEqual([]);
    // Another person cannot delete the owner's view.
    await expectLoginOk(page.request, w.agency.adminEmail);
    const [mineNow] = await dataOf<Array<{ id: string }>>(await page.request.get(`${TE_API}/views`));
    await expectLoginOk(page.request, w.managerEmail);
    expect((await page.request.delete(`${TE_API}/views/${mineNow.id}`)).status()).toBe(404);
    await expectLoginOk(page.request, w.agency.adminEmail);
    expect(await dataOf<unknown[]>(await page.request.get(`${TE_API}/views`))).toHaveLength(1);
  });

  test("a saved view's own chip is removed with its x, and the view limit and name rules hold at the endpoint", async ({ page }) => {
    test.setTimeout(240_000);
    const w = await seedTripWorld(page, ["ann-quote"]);
    await expectLoginOk(page.request, w.agency.adminEmail);
    const filters = { kind: "quote" };
    // Name rules: trimmed, 1..40 characters.
    expect((await page.request.post(`${TE_API}/views`, { data: { name: "   ", filters } })).status()).toBe(400);
    expect((await page.request.post(`${TE_API}/views`, { data: { name: "x".repeat(41), filters } })).status()).toBe(400);
    expect((await page.request.post(`${TE_API}/views`, { data: { name: "ok", filters: { kind: "nonsense" } } })).status()).toBe(400);
    const trimmed = await dataOf<{ name: string }>(await page.request.post(`${TE_API}/views`, { data: { name: "  Padded  ", filters } }), 201);
    expect(trimmed.name).toBe("Padded");
    for (let i = 2; i <= 20; i += 1) await dataOf(await page.request.post(`${TE_API}/views`, { data: { name: `View ${i}`, filters } }), 201);
    const over = await page.request.post(`${TE_API}/views`, { data: { name: "One too many", filters } });
    expect(over.status()).toBe(409);
    expect(await over.text()).toContain("trip_views_limit");

    // On screen, at the cap, Save this view says so and saves nothing.
    await openTripExplorer(page, w.agency.adminEmail);
    await page.getByTestId("button-trip-save-view").click();
    await expect(page.getByTestId("text-trip-status")).toHaveText("You can keep up to 20 saved views. Remove one to save another.");
    expect(await dataOf<unknown[]>(await page.request.get(`${TE_API}/views`))).toHaveLength(20);
    // Removing one makes room.
    const first = (await dataOf<Array<{ id: string; name: string }>>(await page.request.get(`${TE_API}/views`)))[0];
    await page.getByTestId(`button-trip-view-remove-${first.id}`).click();
    await expect.poll(async () => (await dataOf<unknown[]>(await page.request.get(`${TE_API}/views`))).length).toBe(19);
    await page.getByTestId("button-trip-save-view").click();
    await expect(page.getByTestId("text-trip-status")).toContainText("View saved as");
  });
});
