import "../helpers/test-db-env";
import { apiCreateClient, apiCreateQuoteDeal, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { seedDealsAgency, seedPlatformAdmin } from "../helpers/seed";
import { drillToHotel, putHotelOnQuote, seedPlace } from "../helpers/travel-data";

/**
 * Travel data as the agency owner sees it (/agency/travel-data): read only. The Super Admin's editable copy is in
 * e2e/super-admin/travel-data-edit.spec.ts.
 */

test.describe("travel data, agency owner (read only)", () => {
  test("shows the tiles, tabs and four columns, and drills country > destination > resort > hotel with no edit controls", async ({ page }) => {
    const agency = await seedDealsAgency();
    const place = await seedPlace();
    // The agent's quote uses the hotel, so the owner's "used in" count is for their own agency.
    const agentId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, agentId);
    await putHotelOnQuote(deal.quoteId, place.hotelId, agency.ref.operator);

    await signIn(page, agency.adminEmail);
    await page.goto("/agency/travel-data");
    await expect(page.getByTestId("page-travel-data")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Travel data" })).toBeVisible();

    // Seven count tiles and five tabs.
    for (const key of ["countries", "destinations", "resorts", "hotels", "boards", "rooms", "packages"]) {
      await expect(page.getByTestId(`tile-${key}`)).toBeVisible();
      await expect(page.getByTestId(`tile-value-${key}`)).toHaveText(/^\d+$/);
    }
    for (const key of ["places", "hotels", "boards", "rooms", "packages"]) await expect(page.getByTestId(`tab-${key}`)).toBeVisible();
    for (const level of ["country", "destination", "resort", "hotel"]) await expect(page.getByTestId(`travel-column-${level}`)).toBeVisible();

    // No Super Admin controls anywhere on the page.
    await expect(page.getByTestId("button-travel-import")).toHaveCount(0);
    await expect(page.getByTestId("button-travel-export")).toHaveCount(0);
    await expect(page.getByTestId("button-add-country")).toHaveCount(0);

    await drillToHotel(page, place);
    await expect(page.getByTestId("text-editor-crumb")).toContainText(place.resortName);
    await expect(page.getByTestId("input-hotel-name")).toHaveAttribute("readonly", "");
    await expect(page.getByTestId("switch-editor-active")).toBeDisabled();
    await expect(page.getByTestId("button-editor-save")).toHaveCount(0);
    await expect(page.getByTestId("button-editor-delete")).toHaveCount(0);
    await expect(page.getByTestId("button-add-hotel")).toHaveCount(0);
    // The count is the owner's own agency only.
    await expect(page.getByTestId("text-editor-usage")).toContainText("1 quote in your agency");

    // The type tabs are plain tables: no inputs, no switches, a Showing pill instead.
    await page.getByTestId("tab-boards").click();
    await expect(page.getByTestId("travel-type-list-board-basis")).toBeVisible();
    await expect(page.getByTestId("button-add-type-board-basis")).toHaveCount(0);
    await expect(page.getByTestId("travel-type-list-board-basis").locator("input")).toHaveCount(0);
    await expect(page.locator('[data-testid^="switch-type-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="pill-type-"]').first()).toBeVisible();
  });

  test("the owner cannot change or export the shared catalogue through the API, and the Super Admin can", async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const place = await seedPlace();

    await signIn(page, agency.adminEmail);
    // Reads are fine for the owner.
    expect((await page.request.get("/api/v2/travel-data/overview")).status()).toBe(200);
    // Every write is refused.
    const patch = await page.request.patch(`/api/v2/settings/countries/${place.countryId}`, { data: { is_active: false } });
    expect(patch.status(), await patch.text()).toBe(403);
    expect((await page.request.patch(`/api/v2/settings/accommodations/${place.hotelId}`, { data: { is_active: false } })).status()).toBe(403);
    expect((await page.request.delete(`/api/v2/settings/countries/${place.countryId}`)).status()).toBe(403);
    expect((await page.request.get("/api/v2/travel-data/export.csv")).status()).toBe(403);
    expect((await page.request.post("/api/v2/travel-data/import", { data: { csv: "a", commit: false } })).status()).toBe(403);

    // An agent has no Travel data at all.
    await signIn(page, agency.agentEmail);
    expect((await page.request.get("/api/v2/travel-data/overview")).status()).toBe(403);

    // The Super Admin reads the same data and may edit it.
    await signIn(page, platform.email);
    expect((await page.request.get("/api/v2/travel-data/overview")).status()).toBe(200);
    const edit = await page.request.patch(`/api/v2/settings/countries/${place.countryId}`, { data: { currency: "EUR" } });
    expect(edit.status(), await edit.text()).toBe(200);
  });
});
