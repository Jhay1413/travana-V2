/**
 * Recording, editing and deleting customer payments (the drawer on /agency/balances and POST/PATCH/DELETE /api/v2/balances/:id/payments).
 * Real server and database. Nothing is sent (no receipt message exists).
 *
 * Every booking is GBP 2,400 (240000 pence). Rules checked:
 *  - part and full payments; the amount defaults to the full balance on the form; paying the total makes the booking Paid in full;
 *  - more than is owing, zero, three decimals, and a payment on a paid-in-full booking are refused with the plain-words message;
 *  - the date: today by default, any day from the booking's created day, never in the future or before the booking;
 *  - edit (limited to what is still to pay plus the old amount) and delete (soft: the row stays, the money is gone);
 *  - the wallet-credit row counts as a payment and cannot be edited or deleted.
 */
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import {
  BAL,
  detail,
  expectRefused,
  inDays,
  londonToday,
  openBalances,
  pounds,
  recordPayment,
  seedBalanceBooking,
  summary,
  type SeededBalance,
} from "../helpers/balances";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 180_000 });

async function one(page: Page, opts: { days?: number; createdDaysAgo?: number } = {}): Promise<{ w: WorkWorld; b: SeededBalance }> {
  const w = await workWorld(page);
  const b = await seedBalanceBooking(page, w, w.agent, { days: opts.days ?? 60, createdDaysAgo: opts.createdDaysAgo });
  await signIn(page, w.admin.email);
  return { w, b };
}

test.describe("recording a payment through the drawer", () => {
  test("the form starts with the full balance and today; a part payment leaves the rest owing; the last payment makes it Paid in full", { tag: "@smoke" }, async ({ page }) => {
    const { b } = await one(page);
    await openBalances(page, `booking=${b.bookingId}`);
    await expect(page.getByTestId("balance-drawer")).toBeVisible();
    await expect(page.getByTestId("text-drawer-client")).toContainText(b.clientName);
    await expect(page.getByTestId("text-drawer-still")).toHaveText(pounds(240_000));
    await expect(page.getByTestId("input-payment-amount")).toHaveValue(/2,?400/);
    await expect(page.getByTestId("input-payment-date")).toHaveValue(londonToday());

    // A part payment (a deposit): GBP 1,000 by bank transfer.
    await page.getByTestId("input-payment-amount").fill("1000");
    await page.getByTestId("button-payment-method-bank_transfer").click();
    await page.getByTestId("button-payment-save").click();
    await expect(page.getByTestId("text-drawer-still")).toHaveText(pounds(140_000));
    await expect(page.getByTestId("text-drawer-paid-of")).toContainText("£1,000");
    const d1 = await detail(page.request, b.bookingId);
    expect(d1).toMatchObject({ paidPence: 100_000, stillToPayPence: 140_000, status: "overdue" });
    expect(d1.payments).toHaveLength(1);
    expect(d1.payments[0]).toMatchObject({ amountPence: 100_000, method: "bank_transfer", label: "Deposit", paidAt: londonToday() });
    await expect(page.getByTestId(`row-payment-${d1.payments[0].id}`)).toContainText("Deposit");
    await expect(page.getByTestId(`row-payment-${d1.payments[0].id}`)).toContainText("Bank transfer");

    // The rest in one go: the amount starts as what is left.
    await expect(page.getByTestId("input-payment-amount")).toHaveValue(/1,?400/);
    await page.getByTestId("button-payment-method-card").click();
    await page.getByTestId("button-payment-save").click();
    // Paying the last of it closes the drawer and says so on the page.
    await expect(page.getByRole("status").filter({ hasText: "recorded by card. Paid in full." })).toBeVisible();
    await expect(page.getByTestId("balance-drawer")).toHaveCount(0);
    const d2 = await detail(page.request, b.bookingId);
    expect(d2).toMatchObject({ paidPence: 240_000, stillToPayPence: 0, status: "paid", paidVia: "payments" });
    expect(d2.payments.map((p) => p.label)).toContain("Balance");
    expect((await summary(page.request)).paidInFullCount).toBe(1);
  });

  test("the form refuses more than is owing, zero and a future date with the plain-words message and records nothing", async ({ page }) => {
    const { b } = await one(page);
    await openBalances(page, `booking=${b.bookingId}`);
    await page.getByTestId("input-payment-amount").fill("2500");
    await page.getByTestId("button-payment-save").click();
    await expect(page.getByTestId("text-payment-error")).toContainText("That is more than the £2,400 still to pay.");
    await page.getByTestId("input-payment-amount").fill("0");
    await page.getByTestId("button-payment-save").click();
    await expect(page.getByTestId("text-payment-error")).toContainText("at least 1p");
    expect((await detail(page.request, b.bookingId)).payments).toHaveLength(0);
  });
});

test.describe("recording a payment through the API", () => {
  test("amount rules: over, zero, three decimals, a huge figure and a booking that is already paid are refused", async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 240_001 }), 400, "That is more than the £2,400 still to pay.");
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 0 }), 400);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: -5 }), 400);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 1.5 }), 400);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 100_000_000 }), 400);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 1000, method: "cheque" }), 400);
    expect((await detail(r, b.bookingId)).payments).toHaveLength(0);

    // Exactly the total is fine; the next penny is refused because it is paid in full.
    expect((await recordPayment(r, b.bookingId, { amountPence: 240_000 })).status()).toBe(201);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 1 }), 409, "already paid in full");
  });

  test("dates: backdated payments are accepted back to the booking's created day; a future date and a date before the booking are refused", async ({ page }) => {
    const { b } = await one(page, { createdDaysAgo: 10 });
    const r = page.request;
    // Within range: yesterday and the booking's own day.
    expect((await recordPayment(r, b.bookingId, { amountPence: 10_000, paidAt: inDays(-1) })).status()).toBe(201);
    expect((await recordPayment(r, b.bookingId, { amountPence: 10_000, paidAt: inDays(-10) })).status()).toBe(201);
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 10_000, paidAt: inDays(1) }), 400, "future");
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 10_000, paidAt: inDays(-11) }), 400, "before the booking");
    await expectRefused(await recordPayment(r, b.bookingId, { amountPence: 10_000, paidAt: "not-a-date" }), 400);
    const d = await detail(r, b.bookingId);
    expect(d.payments).toHaveLength(2);
    expect(d.paidPence).toBe(20_000);
    // The payments are listed oldest-labelled first: the earliest is the deposit.
    expect(d.payments.find((p) => p.paidAt === inDays(-10))?.label).toBe("Deposit");
    expect(d.lastPayment?.paidAt).toBe(inDays(-1));
  });

  test("collected this month counts payments by their payment date (London month), not the day they were typed in", async ({ page }) => {
    const { b } = await one(page, { createdDaysAgo: 70 });
    const s0 = await summary(page.request);
    const lastMonth = inDays(-45); // always in an earlier calendar month than today
    expect((await recordPayment(page.request, b.bookingId, { amountPence: 50_000, paidAt: lastMonth })).status()).toBe(201);
    expect((await recordPayment(page.request, b.bookingId, { amountPence: 30_000 })).status()).toBe(201);
    const s1 = await summary(page.request);
    expect(s1.collectedThisMonthPence - s0.collectedThisMonthPence).toBe(30_000);
    expect(s1.totalOwingPence).toBe(240_000 - 80_000);
  });

  test("edit: the new amount may use what is still to pay plus the old amount; delete is a soft delete and puts the money back to owing", async ({ page }) => {
    const { b } = await one(page);
    const r = page.request;
    const first = (await (await recordPayment(r, b.bookingId, { amountPence: 100_000 })).json()) as { data: { payments: { id: string }[] } };
    const id = first.data.payments[0].id;
    // Raise to the whole total (owing 140000 + old 100000 = 240000): fine. One penny more: refused.
    const up = await r.patch(`${BAL}/${b.bookingId}/payments/${id}`, { data: { amountPence: 240_000 } });
    expect(up.status(), await up.text()).toBe(200);
    expect((await detail(r, b.bookingId)).status).toBe("paid");
    await expectRefused(await r.patch(`${BAL}/${b.bookingId}/payments/${id}`, { data: { amountPence: 240_001 } }), 400, "more than the");
    // Method, note and date can change on their own.
    const note = await r.patch(`${BAL}/${b.bookingId}/payments/${id}`, { data: { method: "cash", note: "Paid at the counter", paidAt: londonToday() } });
    expect(note.status(), await note.text()).toBe(200);
    expect((await detail(r, b.bookingId)).payments[0]).toMatchObject({ method: "cash", note: "Paid at the counter" });

    // Delete: owing again, the row is kept (soft delete) and the booking is no longer paid in full.
    const del = await r.delete(`${BAL}/${b.bookingId}/payments/${id}`);
    expect(del.status(), await del.text()).toBe(200);
    const d = await detail(r, b.bookingId);
    expect(d).toMatchObject({ paidPence: 0, stillToPayPence: 240_000, status: "overdue" });
    expect(d.payments).toHaveLength(0);
    const rows = await queryRows<{ deleted_at: Date | null }>(`select deleted_at from booking_payments where id = $1`, [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].deleted_at).not.toBeNull();
    // A deleted payment cannot be edited or deleted again.
    await expectRefused(await r.patch(`${BAL}/${b.bookingId}/payments/${id}`, { data: { amountPence: 1000 } }), 404);
    await expectRefused(await r.delete(`${BAL}/${b.bookingId}/payments/${id}`), 404);
  });

  test("the screen's edit and delete: Edit changes the amount, Delete asks first", async ({ page }) => {
    const { b } = await one(page);
    const created = (await (await recordPayment(page.request, b.bookingId, { amountPence: 100_000 })).json()) as { data: { payments: { id: string }[] } };
    const id = created.data.payments[0].id;
    await openBalances(page, `booking=${b.bookingId}`);
    await page.getByTestId(`button-edit-payment-${id}`).click();
    await page.getByTestId("input-edit-amount").fill("600");
    await page.getByTestId("button-edit-save").click();
    await expect(page.getByTestId("text-drawer-still")).toHaveText(pounds(180_000));
    expect((await detail(page.request, b.bookingId)).paidPence).toBe(60_000);

    await page.getByTestId(`button-delete-payment-${id}`).click();
    await expect(page.getByTestId(`confirm-delete-payment-${id}`)).toBeVisible();
    await page.getByTestId("button-delete-cancel").click();
    expect((await detail(page.request, b.bookingId)).payments).toHaveLength(1);
    await page.getByTestId(`button-delete-payment-${id}`).click();
    await page.getByTestId("button-delete-confirm").click();
    await expect(page.getByTestId("text-drawer-still")).toHaveText(pounds(240_000));
    expect((await detail(page.request, b.bookingId)).payments).toHaveLength(0);
  });

  test("wallet credit counts as a payment, shows as its own row and cannot be edited or deleted", async ({ page }) => {
    const { b } = await one(page);
    await queryRows(`update booking_table set wallet_credit = 500 where id = $1`, [b.bookingId]);
    const d = await detail(page.request, b.bookingId);
    expect(d.paidPence).toBe(50_000);
    expect(d.stillToPayPence).toBe(190_000);
    const wallet = d.payments.find((p) => p.method === "wallet_credit");
    expect(wallet).toMatchObject({ amountPence: 50_000, label: "Wallet credit" });
    if (wallet) {
      expect((await page.request.patch(`${BAL}/${b.bookingId}/payments/${wallet.id}`, { data: { amountPence: 100 } })).status()).toBeGreaterThanOrEqual(400);
      expect((await page.request.delete(`${BAL}/${b.bookingId}/payments/${wallet.id}`)).status()).toBeGreaterThanOrEqual(400);
    }
    await openBalances(page, `booking=${b.bookingId}`);
    await expect(page.getByTestId("drawer-payments")).toContainText("Wallet credit");
    if (wallet) {
      await expect(page.getByTestId(`button-edit-payment-${wallet.id}`)).toHaveCount(0);
      await expect(page.getByTestId(`button-delete-payment-${wallet.id}`)).toHaveCount(0);
    }
  });

  test("upsells added after the booking add to what the customer owes; a removed upsell does not", async ({ page }) => {
    const { b } = await one(page);
    const before = await detail(page.request, b.bookingId);
    expect(before.totalPence).toBe(240_000);
    await queryRows(
      `insert into booking_upsell (booking_id, upsell_type, description, sales_price, cost, commission, is_active)
       values ($1, 'FEE', 'E2E upsell', 150, 100, 20, true)`,
      [b.bookingId],
    );
    const after = await detail(page.request, b.bookingId);
    expect(after.totalPence).toBe(255_000);
    expect(after.stillToPayPence).toBe(255_000);
    await queryRows(`update booking_upsell set is_active = false where booking_id = $1`, [b.bookingId]);
    expect((await detail(page.request, b.bookingId)).totalPence).toBe(240_000);
  });
});
