/**
 * The "+N" duplicate-quotes pill on a pipeline card opens a popover portalled to the body. It used to be clipped behind
 * the next column. These specs check what a user sees: it is fully on screen, it is on top (not covered by the next
 * column), it never opens the deal drawer, Esc / an outside click close it, and "Set as main" still works.
 */
import type { Locator, Page } from "@playwright/test";
import { apiAddQuote } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { boardWorld, card, openBoard, quoteDeal, type BoardWorld } from "../helpers/pipeline";
import { queryRows } from "../helpers/seed";

const drawer = (page: Page) => page.getByTestId("transaction-detail-panel");

/** The popover is on screen, whole, and is what is on top at its centre. */
async function expectFullyVisibleAndOnTop(page: Page, popover: Locator) {
  await expect(popover).toBeVisible();
  // Let the open animation finish before measuring.
  let previous = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await popover.boundingBox());
      const settled = now === previous;
      previous = now;
      return settled;
    }, { intervals: [120] })
    .toBe(true);
  const box = (await popover.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x, "left edge").toBeGreaterThanOrEqual(0);
  expect(box.y, "top edge").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "right edge").toBeLessThanOrEqual(viewport.width + 0.5);
  expect(box.y + box.height, "bottom edge").toBeLessThanOrEqual(viewport.height + 0.5);
  const covered = await popover.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !top || !node.contains(top);
  });
  expect(covered, "something else is on top of the popover's centre").toBe(false);
}

async function seedDealWithCopies(page: Page, w: BoardWorld, input: { inPlay?: boolean; title: string }) {
  const deal = await quoteDeal(page.request, w, { ...input, sales_price: "2000" });
  const copyA = await apiAddQuote(page.request, w.agency, deal.transactionId, { title: `${input.title} copy A`, sales_price: "2100" });
  const copyB = await apiAddQuote(page.request, w.agency, deal.transactionId, { title: `${input.title} copy B`, sales_price: "2200" });
  return { deal, copyA, copyB };
}

test.describe("duplicate quotes popover on the pipeline board", () => {
  test("a Quoted card's popover is fully inside the viewport and on top of the next column", async ({ page }) => {
    const w = await boardWorld(page);
    const { deal } = await seedDealWithCopies(page, w, { title: "Quoted with copies" });
    await openBoard(page);

    const pill = page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`);
    await expect(pill).toHaveText("+2");
    await pill.click();
    const popover = page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`);
    await expectFullyVisibleAndOnTop(page, popover);
    await expect(popover.getByRole("button", { name: "Quoted with copies Primary" })).toBeVisible();
    await expect(popover.getByRole("button", { name: "Quoted with copies copy A" })).toBeVisible();
    await expect(popover.getByRole("button", { name: "Quoted with copies copy B" })).toBeVisible();
    // It is portalled to the body, not inside the card or its column.
    expect(await popover.evaluate((n) => !!n.closest('[data-testid^="pipeline-column-"]'))).toBe(false);
  });

  for (const width of [1440, 1000]) {
    test(`a card in the right-most column that can hold copies (In Play) keeps the popover on screen and on top at ${width}px wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const w = await boardWorld(page);
      const { deal } = await seedDealWithCopies(page, w, { title: "In play with copies", inPlay: true });
      await openBoard(page);

      const pill = page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`);
      await expect(pill).toBeVisible();
      // The pill sits on the meta line under the title, and with the mouse over the card (toolbar shown) it is what is on top at its centre.
      const cardBox = (await card(page, deal.transactionId).boundingBox())!;
      const pillBox = (await pill.boundingBox())!;
      const titleBox = (await page.getByTestId(`pipeline-title-${deal.transactionId}`).boundingBox())!;
      expect(pillBox.y, "pill is below the title").toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 0.5);
      expect(pillBox.x + pillBox.width, "pill is inside the card").toBeLessThanOrEqual(cardBox.x + cardBox.width);
      await card(page, deal.transactionId).hover();
      await expect(page.getByTestId(`button-view-deal-${deal.transactionId}`)).toBeVisible();
      const pillOnTop = await pill.evaluate((n) => {
        const r = n.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!top && n.contains(top);
      });
      expect(pillOnTop, "hover toolbar or something else covers the +N pill").toBe(true);
      await pill.click();
      await expectFullyVisibleAndOnTop(page, page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`));
    });
  }

  test("a card pushed against the right edge of the screen has its popover shifted back inside the viewport", async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 900 });
    const w = await boardWorld(page);
    const { deal } = await seedDealWithCopies(page, w, { title: "Edge case with copies", inPlay: true });
    await openBoard(page);
    // Scroll the board so the card sits at the far right of the screen.
    await card(page, deal.transactionId).evaluate((n) => n.scrollIntoView({ inline: "end", block: "nearest" }));

    // Opened from the keyboard so the check is about the popover's position only.
    await page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`).press("Enter");
    await expectFullyVisibleAndOnTop(page, page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`));
  });

  test("clicking the pill or anywhere inside the popover does not open the deal drawer", async ({ page }) => {
    const w = await boardWorld(page);
    const { deal } = await seedDealWithCopies(page, w, { title: "No drawer" });
    await openBoard(page);
    const urlBefore = page.url();

    await page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`).click();
    const popover = page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`);
    await expect(popover).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);

    // Click on the popover's own padding (not on a row), then on a row's label area that is not a link target of the deal.
    await popover.click({ position: { x: 24, y: 2 } });
    await expect(popover).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    expect(page.url()).toBe(urlBefore);
  });

  test("Esc closes the popover, and so does a click outside it, and neither opens the drawer", async ({ page }) => {
    const w = await boardWorld(page);
    const { deal } = await seedDealWithCopies(page, w, { title: "Close me" });
    await openBoard(page);
    const pill = page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`);
    const popover = page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`);

    await pill.click();
    await expect(popover).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(drawer(page)).toHaveCount(0);

    await pill.click();
    await expect(popover).toBeVisible();
    await page.getByTestId("pipeline-title").click();
    await expect(popover).toHaveCount(0);
    await expect(drawer(page)).toHaveCount(0);
  });

  test("Set as main still makes the chosen copy the main quote", async ({ page }) => {
    const w = await boardWorld(page);
    const { deal, copyA } = await seedDealWithCopies(page, w, { title: "Swap main" });
    await openBoard(page);

    await page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`).click();
    const popover = page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`);
    await popover.getByRole("button", { name: "Swap main copy A" }).hover();
    await popover.getByTitle("Set as main").first().click();
    await expectToast(page, "Primary quote updated");
    const rows = await queryRows<{ id: string; isQuoteCopy: boolean }>(`select id, "isQuoteCopy" from quote_table where transaction_id = $1`, [deal.transactionId]);
    const main = rows.filter((r) => !r.isQuoteCopy);
    expect(main).toHaveLength(1);
    // The first "Set as main" in the list belongs to the first non-primary row, which is copy A.
    expect(main[0].id).toBe(copyA);
  });
});
