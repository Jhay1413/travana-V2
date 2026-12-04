import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { queryRows, REF, seedDealsAgency, unique } from "../helpers/seed";
import { chooseOption, chooseSearchable, pickDate, setNumber } from "../helpers/ui";
import { openBoard } from "../helpers/pipeline";

test.describe("a newly created quote always opens", () => {
  test("New deal > Quote on the pipeline saves the quote and lands on it in the client page layout", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const title = `Pipeline new ${unique("n")}`;

    await openBoard(page);
    await page.getByTestId("button-new-deal").click();
    await page.getByTestId("button-new-deal-quote").click();

    // Step 1: pick the client.
    const pick = page.getByTestId("dialog-create-pick-client");
    await pick.getByTestId("input-create-client-search").fill(client.surename);
    await pick.getByRole("button", { name: new RegExp(client.surename) }).click();
    await pick.getByTestId("button-create-pick-continue").click();

    // Step 2: the quote drawer.
    const drawer = page.getByTestId("quote-create-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByTestId("input-drawer-title").fill(title);
    await chooseOption(page, drawer.getByLabel("Holiday Type"), "Package Holiday");
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: /Select operator|E2E /i }), REF.operator);
    await pickDate(page, drawer.getByLabel("Travel Date"), "2027-08-02");
    await setNumber(drawer.getByLabel("Nights"), 7);
    await setNumber(drawer.getByLabel("Adults", { exact: true }), 2);
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Select country" }), "Spain");
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Search destinations" }), "Majorca");
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Search resort" }), REF.resort);
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Search accommodation" }), REF.accommodation);
    await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Select board basis" }), REF.boardBasis[0]);
    await drawer.getByTestId("drawer-costing-price").fill("2000");
    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Quote created");

    const [created] = await queryRows<{ id: string }>(`select id from quote_table where title = $1`, [title]);
    await expect(page).toHaveURL(new RegExp(`/clients/${client.id}\\?holiday=quote:${created.id}`));
    await expect(page.getByTestId("holiday-top-bar")).toBeVisible();
  });
});
