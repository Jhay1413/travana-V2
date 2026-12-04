/**
 * "I'm interested" on the public shared quote link (/view-quote/:token): recorded straight away, no sign-in.
 *
 * WRITTEN, NOT RUN. Run with `npx playwright test e2e/portal/public-quote-interest.spec.ts`.
 *
 *  - a signed-out visitor presses "I'm interested", sees the confirmation and a sign-in link
 *  - one accepted customer action and one "(via the shared link)" bell are recorded; pressing again adds nothing
 *  - a reload shows the confirmed state; a booked quote cannot be pressed (410, nothing recorded)
 */
import { randomBytes } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "../helpers/fixtures";
import { bookedDeal } from "../helpers/pipeline";
import { seedPortalQuote, seedPortalQuoteWorld } from "../helpers/portal-quotes";
import { queryRows } from "../helpers/seed";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const newToken = () => Array.from(randomBytes(20), (b) => ALPHABET[b % ALPHABET.length]).join("");

let ipCounter = 0;
const ip = () => `10.88.${Math.floor(ipCounter / 250) % 250}.${(ipCounter++ % 250) + 1}`;

async function anonymousPage(browser: Browser, baseURL: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "X-Forwarded-For": ip() } });
  return context.newPage();
}

const actionRows = (quoteId: string) =>
  queryRows<{ action_type: string }>(`select action_type from quote_customer_actions where quote_id = $1 order by created_at`, [quoteId]);

const interestBells = async (userId: string) =>
  Number(
    (await queryRows<{ n: string }>(`select count(*)::text as n from notifications where user_id = $1 and type = 'quote_accepted' and message like '%(via the shared link)'`, [userId]))[0].n,
  );

test.describe("public quote link: I'm interested", () => {
  test("a signed-out visitor is recorded once, sees the confirmation, and a reload keeps it", async ({ page, browser, baseURL }) => {
    const q = await seedPortalQuoteWorld(page);
    const quote = await seedPortalQuote(page, q, { title: "Hotel Playa Azul Majorca", token: newToken(), salesPrice: "2400.00", itinerary: true });

    const visitor = await anonymousPage(browser, baseURL!);
    await visitor.goto(`/view-quote/${quote.token}`);
    await expect(visitor.getByTestId("button-interested")).toBeEnabled();
    await visitor.getByTestId("button-interested").click();

    await expect(visitor.getByTestId("button-interested-confirmed")).toContainText("know you're interested");
    await expect(visitor.getByTestId("button-interested-signin")).toHaveAttribute("href", /\/portal\/login\?next=/);
    await expect(visitor).toHaveURL(new RegExp(`/view-quote/${quote.token}`));

    expect((await actionRows(quote.id)).map((r) => r.action_type)).toEqual(["accepted"]);
    await expect.poll(() => interestBells(q.world.userId)).toBe(1);

    // Pressing again through the API changes nothing and sends nothing.
    const again = await visitor.request.post(`/api/public/quote/${quote.token}/interested`, { data: {} });
    expect(again.status()).toBe(200);
    expect((await actionRows(quote.id)).length).toBe(1);
    expect(await interestBells(q.world.userId)).toBe(1);

    // No free text or identity is accepted.
    expect((await visitor.request.post(`/api/public/quote/${quote.token}/interested`, { data: { note: "hi" } })).status()).toBe(400);

    await visitor.reload();
    await expect(visitor.getByTestId("button-interested-confirmed")).toBeVisible();
    await expect(visitor.getByTestId("button-interested")).toHaveCount(0);
    await visitor.context().close();
  });

  test("a booked quote cannot be pressed: the page is the booked screen and the endpoint answers 410", async ({ page, browser, baseURL }) => {
    const q = await seedPortalQuoteWorld(page);
    const trip = await bookedDeal(page.request, q.world, { title: "Booked Barbados Week", travel_date: "2027-03-10", num_of_nights: 7, adult: 2 });
    const token = newToken();
    await queryRows(`update quote_table set quote_token = $1 where id = $2`, [token, trip.entityId]);

    const visitor = await anonymousPage(browser, baseURL!);
    await visitor.goto(`/view-quote/${token}`);
    await expect(visitor.getByTestId("button-interested")).toHaveCount(0);

    const res = await visitor.request.post(`/api/public/quote/${token}/interested`, { data: {} });
    expect(res.status()).toBe(410);
    expect((await res.json()).code).toBe("BOOKED");
    expect(await actionRows(trip.entityId)).toEqual([]);
    expect(await interestBells(q.world.userId)).toBe(0);
    await visitor.context().close();
  });
});
