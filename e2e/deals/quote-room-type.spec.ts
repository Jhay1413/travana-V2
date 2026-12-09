import type { Locator, Page } from "@playwright/test";
import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedDealsAgency, unique } from "../helpers/seed";
import { chooseSearchable } from "../helpers/ui";

/**
 * Serial lane (see e2e/helpers/lanes.ts): this test inserts rows into the global room_type table, which every
 * quote form lists. Split out of quote.spec.ts so only this one test has to run alone.
 */

async function openQuoteDrawerFromClient(page: Page, clientId: string): Promise<Locator> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-quote").click();
  const drawer = page.getByTestId("quote-create-drawer");
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe("quote room type select", () => {
  test("the chosen room type is first in the list and ticked when the select is reopened", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const names = ["Apple room", "Banana room", "Cherry room"].map((n) => `${n} ${unique("r")}`);
    for (const name of names) await queryRows(`insert into room_type (name) values ($1)`, [name]);

    const drawer = await openQuoteDrawerFromClient(page, client.id);
    const trigger = drawer.getByRole("combobox").filter({ hasText: "Select room type" });
    await chooseSearchable(page, trigger, names[2]);

    await drawer.getByRole("combobox").filter({ hasText: names[2] }).click();
    const options = page.getByRole("listbox").last().getByRole("option");
    await expect(options.first()).toContainText(names[2]);
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "false");
  });
});
