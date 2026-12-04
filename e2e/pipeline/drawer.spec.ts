import type { Page } from "@playwright/test";
import { apiAddQuote } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { boardWorld, bookedDeal, card, cardIn, enquiryDeal, markLost, openBoard, quoteDeal } from "../helpers/pipeline";
import { queryRows } from "../helpers/seed";

const gbp = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);

async function openDrawer(page: Page, transactionId: string) {
  await card(page, transactionId).click();
  const drawer = page.getByTestId("transaction-detail-panel");
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe("deal drawer contents", () => {
  test("a quoted deal's drawer matches its card: title, stage, client, money and margin, operator, stepper and footer", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w, { sales_price: "3000", discounts: "100", service_charge: "40", package_commission: "240", travel_date: "2027-06-14", num_of_nights: 10 });
    await openBoard(page);
    const drawer = await openDrawer(page, deal.transactionId);

    await expect(drawer.getByRole("heading", { name: deal.title })).toBeVisible();
    await expect(drawer).toContainText(`Deal #${deal.transactionId.slice(0, 8)}`);
    await expect(drawer).toContainText("14 Jun 2027 · 10 nights");
    await expect(drawer.getByTestId("stage-pill")).toHaveText("Quoted");
    await expect(drawer).toContainText(w.clientSurname);
    await expect(drawer).toContainText("07700900111");
    // Money: value 3000 - 100 + 40 = 2940, profit 240, margin round(240 / 2940) = 8%.
    await expect(drawer).toContainText(`Cost${gbp(2940)}`);
    await expect(drawer).toContainText(`Profit${gbp(240)}`);
    await expect(drawer).toContainText("Margin8%");
    await expect(drawer.getByTestId("drawer-tour-operator")).toContainText(deal.title);
    await expect(drawer.getByTestId("drawer-tour-operator")).toContainText("E2E Sun Holidays");
    // Stepper: Enquiry done, Quoted is the current step (the orange bar), In-Play and Booked still to do.
    const stepper = drawer.getByTestId("drawer-stage-stepper");
    await expect(stepper.locator("div.flex-1:has(> div.bg-social-orange)")).toHaveText("Quoted");
    await expect(stepper.locator("div.flex-1:has(> div.bg-stage-booked-bg)")).toHaveText("Enquiry");
    await expect(stepper.locator("div.flex-1")).toHaveText(["Enquiry", "Quoted", "In-Play", "Booked"]);
    await expect(drawer.getByTestId("button-drawer-primary")).toHaveText("Open full deal");
    await expect(drawer.getByTestId("button-drawer-mark-lost")).toBeVisible();

    await page.getByTestId("button-close-panel").click();
    await expect(drawer).toBeHidden();
  });

  test("the footer's main button is Open full deal on every stage, there is no Move button, and it opens the deal page", async ({ page }) => {
    const w = await boardWorld(page);
    const enq = await enquiryDeal(page.request, w);
    const quoted = await quoteDeal(page.request, w);
    const inPlay = await quoteDeal(page.request, w, { inPlay: true });
    const booked = await bookedDeal(page.request, w);
    const lost = await quoteDeal(page.request, w);
    await markLost(page.request, lost.transactionId);
    await openBoard(page);
    await page.getByTestId("button-expand-lost").click();

    for (const deal of [enq, quoted, inPlay, booked, lost]) {
      const drawer = await openDrawer(page, deal.transactionId);
      await expect(drawer.getByTestId("button-drawer-primary")).toHaveText("Open full deal");
      await expect(drawer.getByRole("button", { name: /^Move to / })).toHaveCount(0);
      await expect(drawer.getByRole("button", { name: "Open full deal" })).toHaveCount(1); // one entry point, not a header link as well
      await page.getByTestId("button-close-panel").click();
      await expect(drawer).toBeHidden();
    }

    const drawer = await openDrawer(page, booked.transactionId);
    await expect(drawer.getByTestId("button-drawer-mark-lost")).toHaveCount(0); // bookings cannot be lost
    await expect(drawer.getByTestId("drawer-stage-stepper")).toBeVisible();
    await page.getByTestId("button-close-panel").click();

    const lostDrawer = await openDrawer(page, lost.transactionId);
    await expect(lostDrawer.getByTestId("button-drawer-mark-lost")).toHaveCount(0);
    await expect(lostDrawer.getByTestId("drawer-stage-stepper")).toHaveCount(0); // not shown for Lost
    await page.getByTestId("button-close-panel").click();

    const q = await openDrawer(page, quoted.transactionId);
    await q.getByTestId("button-drawer-primary").click();
    await expect(page).toHaveURL(/\/clients\/[^/]+\?holiday=quote:/);
    await expect(page.getByTestId("holiday-top-bar")).toBeVisible();
  });
});

test.describe("Add quote", () => {
  test("only a deal with no quote offers Add quote; on an enquiry it opens the quote drawer prefilled from the enquiry", async ({ page }) => {
    const w = await boardWorld(page);
    const enq = await enquiryDeal(page.request, w, undefined, { travel_date: "2027-08-01", adults: 4 });
    const quoted = await quoteDeal(page.request, w);
    await openBoard(page);
    await expect(page.getByTestId(`button-add-quote-${enq.transactionId}`)).toBeVisible();
    await expect(page.getByTestId(`button-add-quote-${quoted.transactionId}`)).toHaveCount(0);
    await expect(cardIn(page, "Quoted", quoted.transactionId)).toContainText("Cost"); // control: the card did render its money block

    // From the card.
    await page.getByTestId(`button-add-quote-${enq.transactionId}`).click();
    const qd = page.getByTestId("quote-create-drawer");
    await expect(qd).toBeVisible();
    await expect(qd.getByTestId("input-drawer-title")).toHaveValue(enq.title);
    await expect(qd.getByLabel("Adults", { exact: true })).toHaveValue("4");
    await qd.getByRole("button", { name: "Close" }).click();
    await expect(qd).toBeHidden();

    // From the drawer: it shows "No quote yet" and an Add quote button for the same deal.
    const drawer = await openDrawer(page, enq.transactionId);
    await expect(drawer).toContainText("No quote yet");
    await drawer.getByRole("button", { name: "Add quote" }).click();
    await expect(drawer).toBeHidden();
    await expect(qd).toBeVisible();
    await expect(qd.getByTestId("input-drawer-title")).toHaveValue(enq.title);
    expect(await queryRows(`select 1 from quote_table where transaction_id = $1`, [enq.transactionId])).toHaveLength(0);

    // The quoted deal's drawer has Cost/Profit/Margin tiles instead.
    await qd.getByRole("button", { name: "Close" }).click();
    const qdrawer = await openDrawer(page, quoted.transactionId);
    await expect(qdrawer).not.toContainText("No quote yet");
    await expect(qdrawer).toContainText("Margin");
  });
});

test.describe("quote variants", () => {
  test("a deal with copies shows +N; the list marks the primary and 'Set as main' swaps it", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w, { title: "Primary one", sales_price: "2000" });
    const copy = await apiAddQuote(page.request, w.agency, deal.transactionId, { title: "Copy one", sales_price: "2100" });
    await openBoard(page);
    const pill = page.getByTestId(`button-duplicate-quotes-${deal.transactionId}`);
    await expect(pill).toHaveText("+1");
    await pill.click();
    // The list is a popover portalled to the body (so the column cannot clip it), not a child of the card.
    const list = page.getByTestId(`popover-duplicate-quotes-${deal.transactionId}`);
    // Each row is a button named after the quote; the primary one carries a "Primary" badge in its name.
    await expect(list.getByRole("button", { name: "Primary one Primary" })).toBeVisible();
    await expect(list.getByRole("button", { name: "Copy one" })).toBeVisible();
    await expect(list.getByRole("button", { name: "Copy one Primary" })).toHaveCount(0);

    // The button is only revealed on hover, as for a user.
    await list.getByRole("button", { name: "Copy one" }).hover();
    await list.getByTitle("Set as main").click();
    await expectToast(page, "Primary quote updated");
    const rows = await queryRows<{ id: string; isQuoteCopy: boolean }>(`select id, "isQuoteCopy" from quote_table where transaction_id = $1`, [deal.transactionId]);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.isQuoteCopy]))).toEqual({ [deal.entityId]: true, [copy]: false });
  });
});

test.describe("drawer lost actions", () => {
  test("Mark as lost from the drawer closes it, asks to confirm and then moves the deal to Lost", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w);
    await openBoard(page);
    const drawer = await openDrawer(page, deal.transactionId);
    await drawer.getByTestId("button-drawer-mark-lost").click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("alertdialog")).toContainText("Mark as lost?");
    await page.getByTestId("button-confirm-mark-lost").click();
    await expectToast(page, "Deal marked as lost");

    await openBoard(page);
    await page.getByTestId("button-expand-lost").click();
    await expect(cardIn(page, "Lost", deal.transactionId)).toBeVisible();
  });
});
