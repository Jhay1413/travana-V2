import "../helpers/test-db-env";
import type { Locator, Page } from "@playwright/test";
import { apiCreateClient, apiCreateQuoteDeal, dataOf, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { queryRows, seedDealsAgency, seedPlatformAdmin, unique } from "../helpers/seed";
import { drillToHotel, findHotelRow, putHotelOnQuote, seedBoard, seedPlace, seedRoom } from "../helpers/travel-data";

/**
 * Travel data as the Super Admin (/settings/travel-data): edit hotels and the type lists, the delete-or-hide rule,
 * and what hiding does to the agents' pickers. The agency owner's read-only view is in e2e/settings/travel-data.spec.ts.
 */

async function openTravelData(page: Page): Promise<void> {
  await page.goto("/settings/travel-data");
  await expect(page.getByTestId("page-travel-data")).toBeVisible();
}

async function openQuoteDrawer(page: Page, clientId: string): Promise<Locator> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-quote").click();
  const drawer = page.getByTestId("quote-create-drawer");
  await expect(drawer).toBeVisible();
  return drawer;
}

async function hotelRow(id: string) {
  const [row] = await queryRows<{ star_rating: number | null; is_active: boolean }>(`select star_rating, is_active from accomodation_list_table where id = $1`, [id]);
  return row;
}

test.describe("travel data, Super Admin", () => {
  test("edits a hotel's stars, boards and rooms, saves, and the change shows on Catalogue changes", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const place = await seedPlace();
    const tag = unique("e");
    const boardId = await seedBoard(`E2E Board ${tag}`);
    const roomId = await seedRoom(`E2E Room ${tag}`);

    await signIn(page, platform.email);
    await openTravelData(page);
    // Editable controls are all there for the Super Admin.
    await expect(page.getByTestId("button-travel-import")).toBeVisible();
    await expect(page.getByTestId("button-travel-export")).toBeVisible();
    await drillToHotel(page, place);
    await expect(page.getByTestId("editor-hotel-fields")).toBeVisible();

    await page.getByTestId("chip-stars-4").click();
    await page.getByTestId(`chip-board-${boardId}`).click();
    await page.getByTestId(`chip-room-${roomId}`).click();
    await page.getByTestId("button-editor-save").click();
    await expect(page.getByTestId("travel-notice")).toContainText(`${place.hotelName} saved.`);

    expect((await hotelRow(place.hotelId)).star_rating).toBe(4);
    expect(await queryRows(`select 1 from accommodation_board_basis where accommodation_id = $1 and board_basis_id = $2`, [place.hotelId, boardId])).toHaveLength(1);
    expect(await queryRows(`select 1 from accommodation_room_type where accommodation_id = $1 and room_type_id = $2`, [place.hotelId, roomId])).toHaveLength(1);

    // The column row and the editor show the saved state after a reload.
    await page.reload();
    await page.getByTestId(`row-country-${place.countryId}`).click();
    await page.getByTestId(`row-destination-${place.destinationId}`).click();
    await page.getByTestId(`row-resort-${place.resortId}`).click();
    await page.getByTestId(`row-hotel-${place.hotelId}`).click();
    await expect(page.getByTestId("chip-stars-4")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`chip-board-${boardId}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`chip-room-${roomId}`)).toHaveAttribute("aria-pressed", "true");

    // The edit is recorded for the Super Admin to read.
    await page.goto("/platform-admin/catalogue-changes");
    await page.getByTestId("input-catalogue-search").fill(place.hotelName);
    const row = page.locator('[data-testid^="row-catalogue-"]').filter({ hasText: place.hotelName });
    await expect(row.first()).toBeVisible({ timeout: 90_000 });
    await expect(row.first()).toContainText("Edited");
    await expect(row.first()).toContainText("Pat Platform");
  });

  test("deleting an in-use hotel offers 'Hide it instead' and hides it; an unused hotel deletes", async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const used = await seedPlace();
    const unused = await seedPlace();

    const agentId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, agentId);
    await putHotelOnQuote(deal.quoteId, used.hotelId, agency.ref.operator);

    await signIn(page, platform.email);
    await openTravelData(page);

    // In use: the first click explains, the button becomes "Hide it instead", the second click hides.
    await drillToHotel(page, used);
    await expect(page.getByTestId("text-editor-usage")).toContainText("1 quote");
    const del = page.getByTestId("button-editor-delete");
    await expect(del).toHaveText("Delete");
    await del.click();
    await expect(page.getByTestId("text-editor-error")).toContainText(/can.t be deleted/);
    await expect(del).toHaveText("Hide it instead");
    await del.click();
    await expect(page.getByTestId("travel-notice")).toContainText(`${used.hotelName} hidden.`);
    await expect.poll(async () => (await hotelRow(used.hotelId)).is_active).toBe(false);
    // Still there, still on the quote, just switched off.
    expect(await queryRows(`select 1 from quote_accomodation where accomodation_id = $1`, [used.hotelId])).toHaveLength(1);
    await expect(page.getByTestId("switch-editor-active")).toHaveAttribute("aria-checked", "false");

    // Unused: Delete asks to confirm, then removes the row.
    await page.goto("/settings/travel-data");
    await drillToHotel(page, unused);
    await del.click();
    await expect(page.getByTestId("text-editor-error")).toContainText(`Delete ${unused.hotelName}?`);
    await expect(del).toHaveText("Yes, delete");
    await del.click();
    await expect(page.getByTestId("travel-notice")).toContainText(`${unused.hotelName} deleted.`);
    await expect(page.getByTestId(`row-hotel-${unused.hotelId}`)).toHaveCount(0);
    expect(await queryRows(`select 1 from accomodation_list_table where id = $1`, [unused.hotelId])).toHaveLength(0);
  });

  test("a hidden hotel and board are gone from the agents' pickers, while a quote already using them still shows them", async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const place = await seedPlace();
    const tag = unique("h");
    const hiddenBoardName = `E2E HidBoard ${tag}`;
    const shownBoardName = `E2E ShowBoard ${tag}`;
    const hiddenBoard = await seedBoard(hiddenBoardName);
    await seedBoard(shownBoardName);

    // An agent's quote already uses the hotel and the board.
    const agentId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, agentId);
    await putHotelOnQuote(deal.quoteId, place.hotelId, agency.ref.operator);
    await queryRows(`update quote_accomodation set board_basis_id = $1 where quote_id = $2`, [hiddenBoard, deal.quoteId]);

    // Before hiding, the agent can find both through the lookups.
    const lookupNames = async (path: string, key: string): Promise<string[]> =>
      (await dataOf<Array<Record<string, string>>>(await page.request.get(path))).map((r) => r[key]);
    expect(await lookupNames(`/api/v2/lookup/accommodations?search=${encodeURIComponent(place.hotelName)}`, "name")).toContain(place.hotelName);

    // The Super Admin hides both.
    await signIn(page, platform.email);
    const hideHotel = await page.request.patch(`/api/v2/settings/accommodations/${place.hotelId}`, { data: { is_active: false } });
    expect(hideHotel.status(), await hideHotel.text()).toBe(200);
    const hideBoard = await page.request.patch(`/api/v2/settings/board-basis/${hiddenBoard}`, { data: { is_active: false } });
    expect(hideBoard.status(), await hideBoard.text()).toBe(200);

    // The agent can no longer pick them: not in the hotel search, not in the board list.
    await signIn(page, agency.agentEmail);
    expect(await lookupNames(`/api/v2/lookup/accommodations?search=${encodeURIComponent(place.hotelName)}`, "name")).not.toContain(place.hotelName);
    expect(await lookupNames(`/api/v2/lookup/board-basis`, "type")).not.toContain(hiddenBoardName);
    expect(await lookupNames(`/api/v2/lookup/board-basis`, "type")).toContain(shownBoardName);
    // ...but the quote that already uses them can still show them (the form asks for its own ids).
    expect(await lookupNames(`/api/v2/lookup/accommodations?ids=${place.hotelId}`, "name")).toContain(place.hotelName);
    expect(await lookupNames(`/api/v2/lookup/board-basis?ids=${hiddenBoard}`, "type")).toContain(hiddenBoardName);

    // The same on screen: the new-quote form's board list offers the shown board and not the hidden one.
    const drawer = await openQuoteDrawer(page, client.id);
    await drawer.getByRole("combobox").filter({ hasText: "Select board basis" }).click();
    const listbox = page.getByRole("listbox").last();
    await listbox.getByRole("textbox").fill(`E2E `);
    await expect(listbox.getByRole("option", { name: shownBoardName })).toBeVisible();
    await expect(listbox.getByRole("option", { name: hiddenBoardName })).toHaveCount(0);
  });

  test("quick-adding a name the Super Admin hid shows 'hidden by Super Admin', creates nothing and leaves the field blank", async ({ page }) => {
    const agency = await seedDealsAgency();
    const hiddenName = `E2E Hidden Board ${unique("q")}`;
    await seedBoard(hiddenName, false);

    const agentId = await signIn(page, agency.agentEmail);
    expect(agentId).toBeTruthy();
    const client = await apiCreateClient(page.request);
    const drawer = await openQuoteDrawer(page, client.id);
    const trigger = drawer.getByRole("combobox").filter({ hasText: "Select board basis" });
    await trigger.click();
    const listbox = page.getByRole("listbox").last();
    await listbox.getByRole("textbox").fill(hiddenName);
    await expect(listbox.getByRole("option", { name: hiddenName })).toHaveCount(0);
    await listbox.getByTestId("button-searchable-add-new").click();

    const modal = page.getByRole("dialog").filter({ hasText: "Add Board Basis" });
    await modal.getByPlaceholder("e.g. All Inclusive, Half Board...").fill(hiddenName);
    await modal.getByRole("button", { name: "Create Board Basis" }).click();
    await expectToast(page, "Can't use this board basis");
    await expectToast(page, `${hiddenName} is hidden by Super Admin and can't be used`);

    // Nothing was created and the quote's board field is still empty.
    expect(await queryRows(`select 1 from board_basis where type = $1`, [hiddenName])).toHaveLength(1);
    await expect(drawer.getByRole("combobox").filter({ hasText: "Select board basis" })).toBeVisible();
    await expect(drawer.getByRole("combobox").filter({ hasText: hiddenName })).toHaveCount(0);
  });

  test("All hotels lists a hotel under 'Missing details', and the type tables edit in place with a show switch", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const place = await seedPlace();
    const tag = unique("t");
    const boardId = await seedBoard(`E2E Inline ${tag}`);

    await signIn(page, platform.email);
    await openTravelData(page);

    // The hotels tile and tab lead to the table; the "Missing details" filter shows the hotel with its gaps.
    await page.getByTestId("tab-hotels").click();
    await expect(page.getByTestId("travel-hotels-table")).toBeVisible();
    await page.getByTestId("chip-hotel-filter-missing").click();
    const row = await findHotelRow(page, place.hotelId);
    await expect(row).toContainText(place.hotelName);
    await expect(row).toContainText("Missing");
    await expect(row).toContainText("Needs details");
    // The API agrees the hotel is in the missing set.
    const missing = await dataOf<{ rows: Array<{ id: string }> }>(await page.request.get(`/api/v2/travel-data/hotels?filter=missing&search=${encodeURIComponent(place.hotelName)}`));
    expect(missing.rows.map((r) => r.id)).toContain(place.hotelId);

    // Board types: change the name in the box, click away, it is saved.
    await page.getByTestId("tab-boards").click();
    const newName = `E2E Renamed ${tag}`;
    await page.getByTestId(`input-type-name-${boardId}`).fill(newName);
    await page.getByRole("heading", { name: "Travel data" }).click();
    await expect.poll(async () => (await queryRows<{ type: string }>(`select type from board_basis where id = $1`, [boardId]))[0].type).toBe(newName);
    // The code is upper-cased and limited to four letters.
    await page.getByTestId(`input-type-code-${boardId}`).fill("ab12x");
    await expect(page.getByTestId(`input-type-code-${boardId}`)).toHaveValue("AB12");
    await page.getByRole("heading", { name: "Travel data" }).click();
    await expect.poll(async () => (await queryRows<{ code: string | null }>(`select code from board_basis where id = $1`, [boardId]))[0].code).toBe("AB12");

    // The show switch hides it, and back.
    const sw = page.getByTestId(`switch-type-${boardId}`);
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect.poll(async () => (await queryRows<{ is_active: boolean }>(`select is_active from board_basis where id = $1`, [boardId]))[0].is_active).toBe(false);
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "true");

    // Add a room type straight into a new row.
    const roomName = `E2E New Room ${tag}`;
    await page.getByTestId("tab-rooms").click();
    await page.getByTestId("button-add-type-room-types").click();
    await page.getByTestId("input-type-new-name").fill(roomName);
    await page.getByRole("heading", { name: "Travel data" }).click();
    await expect(page.getByTestId("travel-notice")).toContainText(`${roomName} added.`);
    expect(await queryRows(`select 1 from room_type where name = $1`, [roomName])).toHaveLength(1);

    // Package types have the same inline table.
    await page.getByTestId("tab-packages").click();
    await expect(page.getByTestId("travel-type-list-package-types")).toBeVisible();
    await expect(page.getByTestId("button-add-type-package-types")).toBeVisible();
  });

  test("search jumps to the item, opening its columns and editor", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const place = await seedPlace();

    await signIn(page, platform.email);
    await openTravelData(page);
    await page.getByTestId("input-travel-search").fill(place.hotelName);
    const hit = page.getByTestId(`result-hotel-${place.hotelId}`);
    await expect(hit).toBeVisible();
    await expect(hit).toContainText(place.resortName);
    await hit.click();

    await expect(page.getByTestId("travel-search-results")).toHaveCount(0);
    await expect(page.getByTestId("text-editor-heading")).toHaveText(place.hotelName);
    await expect(page.getByTestId("text-editor-crumb")).toContainText(place.countryName);
    await expect(page.getByTestId(`row-country-${place.countryId}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`row-destination-${place.destinationId}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`row-resort-${place.resortId}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`row-hotel-${place.hotelId}`)).toHaveAttribute("aria-pressed", "true");

    // A country hit too, and a search with no match says so.
    await page.getByTestId("input-travel-search").fill(place.countryName);
    await page.getByTestId(`result-country-${place.countryId}`).click();
    await expect(page.getByTestId("text-editor-heading")).toHaveText(place.countryName);
    await page.getByTestId("input-travel-search").fill(`zzqq${unique("n")}`);
    await expect(page.getByTestId("text-search-empty")).toBeVisible();
  });
});
