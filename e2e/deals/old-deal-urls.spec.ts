import { expect, test } from "../helpers/fixtures";
import { boardWorld, bookedDeal, enquiryDeal, quoteDeal } from "../helpers/pipeline";

test.describe("the retired standalone deal pages redirect to the client page layout", () => {
  test("/quotes/:id and /clients/:clientId/quotes/:id open the quote on its client's page", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w);
    const target = new RegExp(`/clients/${w.clientId}\\?holiday=quote:${deal.entityId}$`);

    await page.goto(`/quotes/${deal.entityId}`);
    await expect(page).toHaveURL(target);
    await expect(page.getByTestId("holiday-top-bar")).toBeVisible();

    await page.goto(`/clients/${w.clientId}/quotes/${deal.entityId}`);
    await expect(page).toHaveURL(target);
    await expect(page.getByTestId("holiday-top-bar")).toBeVisible();
  });

  test("the old enquiry and booking URLs redirect too", async ({ page }) => {
    const w = await boardWorld(page);
    const enq = await enquiryDeal(page.request, w);
    await page.goto(`/enquiries/${enq.entityId}`);
    await expect(page).toHaveURL(new RegExp(`/clients/${w.clientId}\\?holiday=enquiry:${enq.entityId}$`));

    const booked = await bookedDeal(page.request, w);
    const bookingRes = await page.request.get(`/api/v2/bookings/transaction/${booked.transactionId}`);
    const booking = (await bookingRes.json()) as { data: { id: string } };
    await page.goto(`/bookings/${booking.data.id}`);
    await expect(page).toHaveURL(new RegExp(`/clients/${w.clientId}\\?holiday=booking:${booking.data.id}$`));
  });

  test("an unknown quote id shows a not-found message instead of an old page", async ({ page }) => {
    await boardWorld(page);
    await page.goto("/quotes/00000000-0000-4000-8000-000000000000");
    await expect(page.getByTestId("deal-redirect-message")).toContainText("Not found");
  });
});
