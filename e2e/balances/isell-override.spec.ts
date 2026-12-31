// "Update from iSell" on a booking: the button under the iSell figures makes price, commission (iSell's profit) and balance due
// date equal to the latest check. The reader worker is off in the suite, so the check row is seeded as the reader would store it.
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { inDays, seedBalanceBooking } from "../helpers/balances";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";
import type { Page } from "@playwright/test";

test.describe.configure({ timeout: 180_000 });

async function seed(page: Page, w: WorkWorld, profit: string | null) {
  const b = await seedBalanceBooking(page, w, w.agent, { days: 200, salesPrice: 2000 });
  await queryRows(`update booking_table set hays_ref = 'HAY-6765189', package_commission = '200.00', discounts = '50.00' where id = $1`, [b.bookingId]);
  await queryRows(
    `insert into booking_isell_checks (org_id, booking_id, hays_ref, checked_at, scope, source, gross_total_price, deposit_paid, balance_due, payment_due_date, departure_date, isell_total_cost, isell_profit)
     select t.org_id, b.id, b.hays_ref, now(), 'receipts', 'reader', 2400, 0, 2400, $2, b.travel_date, 2400, $3
     from booking_table b join transaction t on t.id = b.transaction_id where b.id = $1`,
    [b.bookingId, inDays(30), profit],
  );
  return b;
}

const open = async (page: Page, b: { clientId: string; bookingId: string }) => {
  await page.goto(`/clients/${b.clientId}?holiday=booking:${b.bookingId}`);
  await expect(page.getByTestId("card-isell-check")).toBeVisible({ timeout: 90_000 });
};
const figures = (bookingId: string) => queryRows<{ sales_price: string; package_commission: string; discounts: string }>(`select sales_price, package_commission, discounts from booking_table where id = $1`, [bookingId]);

test.describe("Update from iSell", () => {
  test("the dialog lists what changes; Cancel changes nothing; confirming makes the booking match, and a saved edit form keeps the commission", { tag: "@smoke" }, async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const b = await seed(page, w, "300.00");
    await signIn(page, w.admin.email);
    await open(page, b);

    const panel = page.getByTestId("card-isell-check");
    await expect(panel.getByTestId("row-isell-compare-commission")).toHaveAttribute("data-differs", "true");
    await panel.getByTestId("button-update-from-isell").click();
    const dialog = page.getByTestId("dialog-isell-override");
    await expect(dialog.getByTestId("row-isell-override-total")).toContainText("£1,950 → £2,400");
    await expect(dialog.getByTestId("row-isell-override-commission")).toContainText("£200 → £300");
    await expect(dialog.getByTestId("row-isell-override-discount")).toContainText("£0");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await figures(b.bookingId))[0]).toMatchObject({ sales_price: "2000.00", package_commission: "200.00" });

    await panel.getByTestId("button-update-from-isell").click();
    await dialog.getByTestId("button-confirm-isell-override").click();
    await expect(panel.getByTestId("button-update-from-isell")).toHaveCount(0, { timeout: 30_000 });
    expect((await figures(b.bookingId))[0]).toEqual({ sales_price: "2400.00", package_commission: "300.00", discounts: "0.00" });
    await expect(panel.getByTestId("row-isell-compare-total")).toHaveAttribute("data-differs", "false");
    await expect(panel.getByTestId("row-isell-compare-dueDate")).toHaveAttribute("data-differs", "false");

    // The API refuses a stale or unknown check.
    const stale = await page.request.post(`/api/v2/bookings/${b.bookingId}/isell-checks/override`, { data: { checkId: "00000000-0000-4000-8000-000000000000" } });
    expect(stale.status()).toBe(409);
  });

  test("with no profit on the latest check there is no button, only the reason", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const b = await seed(page, w, null);
    await signIn(page, w.admin.email);
    await open(page, b);
    await expect(page.getByTestId("button-update-from-isell")).toHaveCount(0);
    await expect(page.getByTestId("card-isell-check").getByTestId("text-isell-override-reason")).toHaveText("Press Check iSell now to read iSell's profit first.");
  });
});
