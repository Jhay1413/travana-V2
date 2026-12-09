/**
 * Converting a quote whose deal already has a booking (a deal holds one booking): the API answers 409 DEAL_ALREADY_BOOKED unless
 * `confirmSeparateDeal: true`; with it the quote moves to a NEW deal and is converted there. The screens ask first
 * ("This deal already has a booking") and the quote page shows a banner. Also: a booking made on a lost deal reactivates the deal
 * and counts on the dashboard, and marking an enquiry LOST on a booked deal leaves the booking counted.
 *
 * Not covered: tasks and notes are checked only for the task seeded on the original quote (notes are not seeded).
 */
import type { Page } from "@playwright/test";
import { apiAddQuote, apiCreateEnquiry, dbBookingFor, dbQuote, dbTransaction, openHoliday, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { bookedDeal, boardWorld, cardIn, drag, openBoard, quoteDeal } from "../helpers/pipeline";
import { queryRows, seedQuoteTask } from "../helpers/seed";
import { dbTask } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

const HAYS = "HAY-1234567"; // what bookedDeal uses
const NEW_HAYS = "HAY-7654321";

async function dealCount(clientId: string): Promise<number> {
  const [r] = await queryRows<{ n: string }>(`select count(*)::text as n from transaction where client_id = $1`, [clientId]);
  return Number(r.n);
}

async function bookingCount(orgId: string): Promise<number> {
  const [r] = await queryRows<{ n: string }>(`select count(*)::text as n from booking_table b join transaction t on t.id = b.transaction_id where t.org_id = $1`, [orgId]);
  return Number(r.n);
}

async function originalSnapshot(transactionId: string) {
  const b = await dbBookingFor(transactionId);
  const t = await dbTransaction(transactionId);
  return { bookingId: b.id, hays: b.hays_ref, supplier: b.supplier_ref, bookingTxn: b.transaction_id, status: t.status, active: t.is_active };
}

async function fillConvertDialog(page: Page, hays: string, supplier: string) {
  await page.getByTestId("holiday-top-convert").click();
  const dialog = page.getByTestId("dialog-convert-booking");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("HAYS Ref").fill(hays);
  await dialog.getByLabel(/^Supplier Ref/).fill(supplier);
  await dialog.getByRole("button", { name: "Confirm booking" }).click();
}

test.describe("converting on an already booked deal", () => {
  test("the API answers 409 DEAL_ALREADY_BOOKED for a copy (QUOTE_ALREADY_CONVERTED for the converted quote, even with the flag) and changes nothing", async ({ page }) => {
    const w = await boardWorld(page);
    const d = await bookedDeal(page.request, w, { title: "Booked trip" });
    const copyId = await apiAddQuote(page.request, w.agency, d.transactionId, { title: "Copy", isQuoteCopy: true });
    const before = await originalSnapshot(d.transactionId);
    const deals = await dealCount(w.clientId);

    // The quote that was converted: refused outright, with or without the confirm flag.
    for (const extra of [{}, { confirmSeparateDeal: true }]) {
      const res = await page.request.post(`/api/v2/bookings/convert/${d.entityId}`, { data: { haysRef: NEW_HAYS, supplierRef: "TUI 9", ...extra } });
      expect(res.status(), await res.text()).toBe(409);
      expect((await res.json()).code).toBe("QUOTE_ALREADY_CONVERTED");
    }
    // A different quote on the booked deal: DEAL_ALREADY_BOOKED, carrying the existing booking.
    const res = await page.request.post(`/api/v2/bookings/convert/${copyId}`, { data: { haysRef: NEW_HAYS, supplierRef: "TUI 9" } });
    expect(res.status(), await res.text()).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("DEAL_ALREADY_BOOKED");
    expect(JSON.stringify(body)).toContain(HAYS);
    // An explicit false is the same as no flag.
    const no = await page.request.post(`/api/v2/bookings/convert/${copyId}`, { data: { haysRef: NEW_HAYS, supplierRef: "TUI 9", confirmSeparateDeal: false } });
    expect(no.status()).toBe(409);

    expect(await originalSnapshot(d.transactionId)).toEqual(before);
    expect(await dealCount(w.clientId)).toBe(deals);
    expect((await dbQuote(copyId)).transaction_id).toBe(d.transactionId);
    expect(await bookingCount(w.agency.orgId)).toBe(1);
  });

  test("a COPY quote: the banner says so, Cancel leaves everything unchanged, confirming makes a new deal with its own booking and the original deal, booking, task and board position are untouched", { tag: "@smoke" }, async ({ page }) => {
    const w = await boardWorld(page);
    const d = await bookedDeal(page.request, w, { title: "Booked trip" });
    const taskId = await seedQuoteTask({ userId: w.userId, orgId: w.agency.orgId, branchId: w.agency.branchId, quoteId: d.entityId });
    const copyId = await apiAddQuote(page.request, w.agency, d.transactionId, { title: "Copy trip", isQuoteCopy: true });
    const before = await originalSnapshot(d.transactionId);
    const taskBefore = await dbTask(taskId);
    const deals = await dealCount(w.clientId);

    // The banner, on the copy and on the quote that was converted.
    await openHoliday(page, w.clientId, "quote", copyId);
    await expect(page.getByTestId("banner-deal-booking")).toHaveText(`This quote is part of a deal that already has a booking (${HAYS}). Changes here do not affect that booking. Converting it will create a separate deal.`);
    await openHoliday(page, w.clientId, "quote", d.entityId);
    await expect(page.getByTestId("banner-deal-booking")).toHaveText(`This quote was converted into booking ${HAYS}. Changes here do not affect that booking.`);

    // Cancel: nothing changes.
    await openHoliday(page, w.clientId, "quote", copyId);
    await fillConvertDialog(page, NEW_HAYS, "TUI 77");
    const prompt = page.getByTestId("dialog-separate-deal");
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText("This deal already has a booking");
    await expect(prompt).toContainText(HAYS);
    await page.getByTestId("button-separate-deal-cancel").click();
    await expect(prompt).toHaveCount(0);
    await expect(page.getByTestId("dialog-convert-booking")).toHaveCount(0); // Cancel closes the Convert dialog too
    expect(await originalSnapshot(d.transactionId)).toEqual(before);
    expect(await dealCount(w.clientId)).toBe(deals);
    expect((await dbQuote(copyId)).transaction_id).toBe(d.transactionId);
    expect(await bookingCount(w.agency.orgId)).toBe(1);

    // Confirm: a new deal with its own booking (reopen the Convert dialog first).
    await fillConvertDialog(page, NEW_HAYS, "TUI 77");
    await expect(prompt).toBeVisible();
    await page.getByTestId("button-separate-deal-confirm").click();
    await expect(page).toHaveURL(/holiday=booking:/);
    const moved = await dbQuote(copyId);
    expect(moved.transaction_id).not.toBe(d.transactionId);
    expect(moved.isQuoteCopy).toBe(false);
    const fresh = await dbBookingFor(moved.transaction_id);
    expect(fresh).toMatchObject({ hays_ref: NEW_HAYS, supplier_ref: "TUI 77" });
    expect(fresh.id).not.toBe(before.bookingId);
    expect((await dbTransaction(moved.transaction_id)).status).toBe("on_booking");
    expect(await dealCount(w.clientId)).toBe(deals + 1);
    expect(await bookingCount(w.agency.orgId)).toBe(2);

    // The original deal, its booking, its quote and its task did not move or change.
    expect(await originalSnapshot(d.transactionId)).toEqual(before);
    expect((await dbQuote(d.entityId)).transaction_id).toBe(d.transactionId);
    expect(await dbTask(taskId)).toEqual(taskBefore);

    // Board: both deals are in Booked.
    await openBoard(page);
    await expect(cardIn(page, "Booked", d.transactionId)).toBeVisible();
    await expect(cardIn(page, "Booked", moved.transaction_id)).toBeVisible();
  });

  test("the converted quote's Convert button opens the 'already converted' dialog: Open booking goes to that booking and nothing is created", async ({ page }) => {
    const w = await boardWorld(page);
    const d = await bookedDeal(page.request, w, { title: "Booked trip" });
    const before = await originalSnapshot(d.transactionId);
    await openHoliday(page, w.clientId, "quote", d.entityId);
    const convert = page.getByTestId("holiday-top-convert");
    await expect(convert).toBeVisible();
    await fillConvertDialog(page, NEW_HAYS, "TUI 66");
    const dialog = page.getByTestId("dialog-quote-already-converted");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`This quote was already converted to booking ${HAYS}.`);
    await expect(page.getByTestId("dialog-separate-deal")).toHaveCount(0); // no separate-deal option for the same quote
    await page.getByTestId("button-open-converted-booking").click();
    await expect(page).toHaveURL(/holiday=booking:/);
    expect(await originalSnapshot(d.transactionId)).toEqual(before);
    expect(await bookingCount(w.agency.orgId)).toBe(1);
  });

  test("pipeline 'Move to Booked' asks the same question: Cancel leaves the deal, confirming books the quote on a new deal", async ({ page }) => {
    const w = await boardWorld(page);
    const d = await bookedDeal(page.request, w, { title: "Booked trip" });
    // A copy becomes the deal's main quote and the deal goes back on the Quoted column (the board converts the main quote; the
    // quote that was already converted would be refused outright).
    const copyId = await apiAddQuote(page.request, w.agency, d.transactionId, { title: "Copy trip", isQuoteCopy: true });
    expect((await page.request.patch(`/api/v2/quotes/${copyId}/primary`)).status()).toBeLessThan(300);
    await queryRows(`update transaction set status = 'on_quote' where id = $1`, [d.transactionId]);
    await queryRows(`update quote_table set quote_status = 'quoted' where id = $1`, [copyId]);
    const bookingBefore = await dbBookingFor(d.transactionId);
    const deals = await dealCount(w.clientId);

    await openBoard(page);
    await drag(page, d.transactionId, "Booked");
    const dialog = page.getByTestId("dialog-convert-booking");
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("input-convert-hays-ref").fill(NEW_HAYS);
    await dialog.getByTestId("input-convert-tour-ref").fill("TUI 88");
    await dialog.getByTestId("button-convert-to-booking").click();
    const prompt = page.getByTestId("dialog-separate-deal");
    await expect(prompt).toBeVisible();
    await page.getByTestId("button-separate-deal-cancel").click();
    await expect(prompt).toHaveCount(0);
    expect((await dbBookingFor(d.transactionId)).id).toBe(bookingBefore.id);
    expect(await dealCount(w.clientId)).toBe(deals);
    expect(await bookingCount(w.agency.orgId)).toBe(1);

    // Try again and confirm.
    if (!(await dialog.isVisible())) {
      await drag(page, d.transactionId, "Booked");
      await dialog.getByTestId("input-convert-hays-ref").fill(NEW_HAYS);
      await dialog.getByTestId("input-convert-tour-ref").fill("TUI 88");
    }
    await dialog.getByTestId("button-convert-to-booking").click();
    await page.getByTestId("button-separate-deal-confirm").click();
    await expectToast(page, "Converted to booking");
    const moved = await dbQuote(copyId);
    expect(moved.transaction_id).not.toBe(d.transactionId);
    expect((await dbBookingFor(moved.transaction_id)).hays_ref).toBe(NEW_HAYS);
    expect((await dbBookingFor(d.transactionId)).id).toBe(bookingBefore.id);
    expect(await bookingCount(w.agency.orgId)).toBe(2);
  });
});

test.describe("a deal that was lost and later booked, and an enquiry lost on a booked deal", () => {
  async function monthProfit(page: Page, adminEmail: string): Promise<{ value: string; sub: string }> {
    await signIn(page, adminEmail);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("section-profit-target")).toBeVisible();
    return { value: await page.getByTestId("tile-profit-month-value").innerText(), sub: await page.getByTestId("tile-profit-month").innerText() };
  }

  test("lost quote, then a booking: the deal is active again and the booking is on the admin dashboard", async ({ page }) => {
    const w = await boardWorld(page);
    const d = await quoteDeal(page.request, w, { title: "Lost then booked", package_commission: "100.00", sales_price: "2400" });
    // The quote itself is set to lost (what the quote page does): that switches the deal off.
    const lostRes = await page.request.patch(`/api/v2/quotes/${d.entityId}`, { data: { quote_status: "lost" } });
    expect(lostRes.status(), await lostRes.text()).toBeLessThan(300);
    expect((await dbTransaction(d.transactionId)).is_active).toBe(false);

    const res = await page.request.post(`/api/v2/bookings/convert/${d.entityId}`, { data: { haysRef: HAYS, supplierRef: "TUI 1" } });
    expect(res.status(), await res.text()).toBe(201);
    const txn = await dbTransaction(d.transactionId);
    expect(txn.status).toBe("on_booking");
    expect(txn.is_active).toBe(true);

    const tile = await monthProfit(page, w.agency.adminEmail);
    expect(tile.value).toBe("£100");
    expect(tile.sub).toContain("1 booking so far");
  });

  test("setting the enquiry LOST on a booked deal leaves the deal active and the booking counted", async ({ page }) => {
    const w = await boardWorld(page);
    const enq = await apiCreateEnquiry(page.request, w.agency, w.clientId, w.userId, { title: "Enquiry that won" });
    const quoteId = await apiAddQuote(page.request, w.agency, enq.transactionId, { title: "Won quote", isQuoteCopy: false, package_commission: "100.00", sales_price: "2400" });
    const res = await page.request.post(`/api/v2/bookings/convert/${quoteId}`, { data: { haysRef: HAYS, supplierRef: "TUI 1" } });
    expect(res.status(), await res.text()).toBe(201);
    expect((await dbTransaction(enq.transactionId)).status).toBe("on_booking");

    const lost = await page.request.patch(`/api/v2/enquiries/${enq.enquiryId}`, { data: { status: "LOST" } });
    expect(lost.status(), await lost.text()).toBeLessThan(300);
    expect((await dbTransaction(enq.transactionId)).is_active).toBe(true);
    expect((await dbBookingFor(enq.transactionId)).booking_status).not.toBe("LOST");

    const tile = await monthProfit(page, w.agency.adminEmail);
    expect(tile.value).toBe("£100");
    expect(tile.sub).toContain("1 booking so far");
  });
});
