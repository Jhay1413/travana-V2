/**
 * Seeding and small readers for the Travel data specs. Every row is named with a unique suffix, so specs never
 * collide with each other or with the shared reference data.
 */
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures";
import { queryRows, unique } from "./seed";

export interface SeededPlace {
  countryId: string;
  countryName: string;
  destinationId: string;
  destinationName: string;
  resortId: string;
  resortName: string;
  hotelId: string;
  hotelName: string;
}

/** One country > destination > resort > hotel chain, all active, the hotel with no stars, boards or rooms. */
export async function seedPlace(tag = unique("tp")): Promise<SeededPlace> {
  const countryName = `E2E Land ${tag}`;
  const destinationName = `E2E Isle ${tag}`;
  const resortName = `E2E Bay ${tag}`;
  const hotelName = `E2E Hotel ${tag}`;
  const [c] = await queryRows<{ id: string }>(`insert into country_table (country_name, country_code) values ($1, 'ZZ') returning id`, [countryName]);
  const [d] = await queryRows<{ id: string }>(`insert into destination_table (name, country_id) values ($1, $2) returning id`, [destinationName, c.id]);
  const [r] = await queryRows<{ id: string }>(`insert into resorts_table (name, destination_id) values ($1, $2) returning id`, [resortName, d.id]);
  const [h] = await queryRows<{ id: string }>(`insert into accomodation_list_table (name, resorts_id) values ($1, $2) returning id`, [hotelName, r.id]);
  return { countryId: c.id, countryName, destinationId: d.id, destinationName, resortId: r.id, resortName, hotelId: h.id, hotelName };
}

export async function seedBoard(name: string, active = true): Promise<string> {
  const [row] = await queryRows<{ id: string }>(`insert into board_basis (type, is_active) values ($1, $2) returning id`, [name, active]);
  return row.id;
}

export async function seedRoom(name: string, active = true): Promise<string> {
  const [row] = await queryRows<{ id: string }>(`insert into room_type (name, is_active) values ($1, $2) returning id`, [name, active]);
  return row.id;
}

/** Puts a hotel on a quote (what makes it "in use"). */
export async function putHotelOnQuote(quoteId: string, hotelId: string, operatorId: string): Promise<void> {
  await queryRows(`insert into quote_accomodation (quote_id, accomodation_id, tour_operator_id, no_of_nights) values ($1, $2, $3, 7)`, [quoteId, hotelId, operatorId]);
}

/** Opens the Places columns down to the hotel: country, destination, resort, hotel. */
export async function drillToHotel(page: Page, place: SeededPlace): Promise<void> {
  await page.getByTestId(`row-country-${place.countryId}`).click();
  await page.getByTestId(`row-destination-${place.destinationId}`).click();
  await page.getByTestId(`row-resort-${place.resortId}`).click();
  await page.getByTestId(`row-hotel-${place.hotelId}`).click();
  await expect(page.getByTestId("text-editor-heading")).toHaveText(place.hotelName);
}

/** The "All hotels" table is paged and shared with other specs: step through the pages until the row shows. */
export async function findHotelRow(page: Page, hotelId: string): Promise<Locator> {
  const row = page.getByTestId(`row-hotel-${hotelId}`);
  const next = page.getByTestId("button-hotels-table-next");
  for (let i = 0; i < 200; i++) {
    if (await row.isVisible()) return row;
    if ((await next.count()) === 0 || (await next.isDisabled())) break;
    await next.click();
    await page.waitForTimeout(200);
  }
  await expect(row).toBeVisible();
  return row;
}
