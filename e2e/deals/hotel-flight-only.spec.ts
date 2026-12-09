import type { Locator, Page } from "@playwright/test";
import { apiAddQuote, apiCreateClient, apiCreateEnquiry, apiCreateQuoteDeal, dbBookingFor, openActionsMenu, openHoliday, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { queryRows, REF, seedDealsAgency, unique, type DealsAgency } from "../helpers/seed";
import { chooseSearchable, pickDate, pressChip, setNumber } from "../helpers/ui";

/**
 * The Hotel Only and Flight Only package types (lookup names "Hotel Only" and "Flight Only").
 *  - the quote form shows only the sections each type needs; Hotel Only has a star rating and an optional Flight extra
 *  - the details page has its own badge, facts, "The stay" / "The journey" tab, stops and notice
 *  - changing the type of a saved quote asks first, and saving removes the section the new type does not have
 *  - a booking made from the quote keeps the type, its sections and the star rating
 *  - the enquiry pop-up hides the airport (Hotel Only) or the hotel fields (Flight Only)
 * Not covered here: Import Deal, inbox AI intents, social posts, the customer portal.
 */

/* --------------------------------- helpers -------------------------------- */

async function typeId(name: string): Promise<string> {
  const [row] = await queryRows<{ id: string }>(`select id from package_type_table where name = $1`, [name]);
  if (!row) throw new Error(`Package type "${name}" is not seeded`);
  return row.id;
}

async function agentWithClient(page: Page) {
  const agency = await seedDealsAgency();
  const userId = await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request);
  return { agency, userId, client };
}

async function openCreateQuoteDrawer(page: Page, clientId: string): Promise<Locator> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-quote").click();
  const drawer = page.getByTestId("quote-create-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer.getByTestId("select-holiday-type")).toContainText("Package Holiday");
  return drawer;
}

async function openEditQuoteDrawer(page: Page): Promise<Locator> {
  await openActionsMenu(page);
  await page.getByRole("menuitem", { name: "Edit Quote" }).click();
  const drawer = page.getByTestId("quote-edit-drawer");
  await expect(drawer).toBeVisible();
  return drawer;
}

/** Opens the holiday type picker and clicks the option; does not wait for a confirmation dialog. */
async function pickType(page: Page, drawer: Locator, slug: "hotel-only" | "flight-only" | "package-holiday"): Promise<void> {
  const trigger = drawer.getByTestId("select-holiday-type");
  await trigger.evaluate((node) => node.scrollIntoView({ block: "center" }));
  await trigger.click();
  await page.getByTestId(`option-holiday-type-${slug}`).click();
}

async function setTypeAndWait(page: Page, drawer: Locator, slug: "hotel-only" | "flight-only", label: string): Promise<void> {
  await pickType(page, drawer, slug);
  await expect(drawer.getByTestId("select-holiday-type")).toContainText(label);
}

/** Clicks Save in an edit pop-up and waits for the quote to be saved (PATCH 200), then for the toast. */
async function saveEdit(page: Page, drawer: Locator, quoteId: string): Promise<void> {
  const patch = page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/v2/quotes/${quoteId}`);
  await drawer.getByTestId("form-drawer-submit").click();
  const res = await patch;
  const sent = res.request().postData() ?? "";
  expect(res.status(), `${await res.text()}
request had transfer_type: ${JSON.stringify((JSON.parse(sent || "{}") as Record<string, unknown>).transfer_type)}`).toBe(200);
  await expectToast(page, "Quote updated");
}

async function fillLeg(
  page: Page,
  leg: Locator,
  v: { from: string; to: string; number: string; date: string; time: string },
): Promise<void> {
  await chooseSearchable(page, leg.getByRole("combobox").nth(0), v.from);
  await chooseSearchable(page, leg.getByRole("combobox").nth(1), v.to);
  await leg.getByPlaceholder("e.g. BA2490").fill(v.number);
  await pickDate(page, leg.getByLabel("Departure date"), v.date);
  // The time field sits inside a wrapper, so its label is not linked to the input: it is the first time input in the leg.
  await leg.locator('input[type="time"]').first().fill(v.time);
}

const OUT = { from: REF.airport.name, to: REF.airport2.name, number: "BA123", date: "2027-08-02", time: "07:30" };
const BACK = { from: REF.airport2.name, to: REF.airport.name, number: "BA124", date: "2027-08-09", time: "18:00" };

async function savedQuote(title: string): Promise<{ id: string; transaction_id: string; holiday_type_id: string; num_of_nights: number }> {
  const [row] = await queryRows<{ id: string; transaction_id: string; holiday_type_id: string; num_of_nights: number }>(
    `select id, transaction_id, holiday_type_id, num_of_nights from quote_table where title = $1`,
    [title],
  );
  expect(row, `quote "${title}" was saved`).toBeTruthy();
  return row;
}

async function count(table: "quote_flights" | "quote_accomodation" | "booking_accomodation", column: "quote_id" | "booking_id", id: string): Promise<number> {
  return (await queryRows(`select 1 from ${table} where ${column} = $1`, [id])).length;
}

const HOTEL_BLOCK = (agency: DealsAgency, starRating = 4) => ({
  accomodation_id: agency.ref.accommodation,
  board_basis_id: agency.ref.boardBasis,
  no_of_nights: 7,
  check_in_date_time: "2027-06-14T15:00:00",
  star_rating: starRating,
});

/** A quote of the given type created through the API (set-up only). */
async function apiQuoteOfType(
  page: Page,
  agency: DealsAgency,
  clientId: string,
  userId: string,
  holidayTypeId: string,
  extra: Record<string, unknown>,
  title: string,
) {
  return apiCreateQuoteDeal(page.request, agency, clientId, userId, {
    title,
    sales_price: "1800.00",
    extra: { holiday_type_id: holidayTypeId, ...extra },
  });
}

/* ------------------------------ 1. Hotel Only ----------------------------- */

test.describe("Hotel Only quote", () => {
  test("created through the form with a star rating: no Flights section is offered, and the details page shows the hotel layout", async ({ page }) => {
    const { agency, client } = await agentWithClient(page);
    const title = `Hotel only ${unique("h")}`;
    const drawer = await openCreateQuoteDrawer(page, client.id);

    await drawer.getByTestId("input-drawer-title").fill(title);
    await setTypeAndWait(page, drawer, "hotel-only", "Hotel Only");

    // Sections on offer: no Flights; Hotel and Extras are there.
    for (const id of ["drawer-overview", "drawer-section-travel", "drawer-section-hotel", "drawer-section-extras", "drawer-section-tags"]) {
      await expect(drawer.getByTestId(id), id).toBeVisible();
    }
    await expect(drawer.getByTestId("drawer-section-flights")).toHaveCount(0);
    await expect(drawer.getByTestId("drawer-section-destination")).toHaveCount(0);
    // Travel: nights stay, flight meals / pre-booked seats / transfer type are gone.
    const travel = drawer.getByTestId("drawer-section-travel");
    await expect(travel.getByLabel("Nights")).toBeVisible();
    for (const label of ["Flight meals", "Pre-booked seats", "Transfer"]) {
      await expect(travel.getByText(label, { exact: true }), label).toHaveCount(0);
    }
    // The Flight add-on is offered in Extras.
    await expect(drawer.getByTestId("drawer-section-extras").getByTestId("button-add-extra-flight")).toBeVisible();

    await pickDate(page, drawer.getByLabel("Travel Date"), "2027-08-02");
    await setNumber(travel.getByLabel("Nights"), 7);
    await setNumber(drawer.getByLabel("Adults", { exact: true }), 2);

    const hotel = drawer.getByTestId("drawer-section-hotel");
    await chooseSearchable(page, hotel.getByRole("combobox").filter({ hasText: "Select country" }), "Spain");
    await chooseSearchable(page, hotel.getByRole("combobox").filter({ hasText: "Search destinations" }), "Majorca");
    await chooseSearchable(page, hotel.getByRole("combobox").filter({ hasText: "Search accommodation" }), REF.accommodation);
    await chooseSearchable(page, hotel.getByRole("combobox").filter({ hasText: "Select board basis" }), REF.boardBasis[0]);
    // The star rating select offers 1 to 5.
    await hotel.getByTestId("select-star-rating").click();
    for (const n of [1, 2, 3, 4, 5]) await expect(page.getByTestId(`option-star-rating-${n}`)).toBeVisible();
    await page.getByTestId("option-star-rating-4").click();
    await expect(hotel.getByTestId("select-star-rating")).toContainText("4 stars");
    // A check-in time is only saved together with a check-in date.
    await pickDate(page, hotel.getByLabel("Check-in date"), "2027-08-02");
    await hotel.getByLabel("Check-in time").fill("15:00");
    await drawer.getByTestId("drawer-costing-price").fill("1800");

    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Quote created");

    const q = await savedQuote(title);
    expect(q.holiday_type_id).toBe(await typeId("Hotel Only"));
    const rows = await queryRows<{ star_rating: number | null; is_primary: boolean }>(`select star_rating, is_primary from quote_accomodation where quote_id = $1`, [q.id]);
    expect(rows).toEqual([{ star_rating: 4, is_primary: true }]);
    expect(await count("quote_flights", "quote_id", q.id)).toBe(0);

    // A second quote on the deal lets the compare card appear.
    await apiAddQuote(page.request, agency, q.transaction_id, { title: "Package alternative", sales_price: "2000" });

    await openHoliday(page, client.id, "quote", q.id);
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Hotel only");
    await expect(page.getByRole("img", { name: "4 star hotel" })).toBeVisible();
    const strip = page.getByTestId("holiday-hero-strip");
    await expect(strip).toContainText("Check in");
    await expect(strip).toContainText("Check out");
    await expect(page.getByTestId("holiday-hero-per-person")).toContainText("per person");
    await expect(page.getByTestId("holiday-hero-per-person")).toContainText("· hotel only");

    const facts = page.getByTestId("holiday-facts-card");
    await expect(facts.getByTestId("holiday-fact-hotel-name")).toContainText(REF.accommodation);
    await expect(facts.getByTestId("holiday-fact-destination")).toContainText("Majorca");
    await expect(facts.getByTestId("holiday-fact-star-rating")).toContainText("4 star");
    await expect(facts.getByTestId("holiday-fact-board-type")).toContainText(REF.boardBasis[0]);
    await expect(facts.getByTestId("holiday-fact-check-in-date")).toBeVisible();
    // Only that the row appears: the clock value itself depends on the server's time zone handling of check_in_date_time (timestamptz).
    await expect(facts.getByTestId("holiday-fact-check-in-time")).toBeVisible();
    await expect(facts.getByTestId("holiday-fact-check-out-date")).toBeVisible();
    await expect(facts.getByTestId("holiday-fact-nights")).toContainText("7 nights");
    await expect(facts.getByTestId("holiday-fact-passengers")).toBeVisible();
    // Nothing was typed for the room type, so that row is not shown.
    await expect(facts.getByTestId("holiday-fact-room-type")).toHaveCount(0);

    await expect(page.getByTestId("holiday-trip-costings-tab-trip")).toHaveText("The stay");
    for (const stop of ["stay-checkin", "stay-nights", "stay-checkout"]) {
      await expect(page.getByTestId(`trip-stop-${stop}`), stop).toBeVisible();
    }
    await expect(page.getByTestId("holiday-trip-notice")).toContainText("No flights or transfers in this quote.");
    await expect(page.getByTestId("holiday-trip-notice-add-flights")).toBeVisible();
    await expect(page.getByTestId("holiday-trip-notice-add-transfer")).toBeVisible();

    await expect(page.getByTestId("holiday-link-kind-badge").first()).toHaveText("HOTEL");
    const compare = page.getByTestId("holiday-compare-card");
    await expect(compare).toBeVisible();
    await expect(compare.getByRole("rowheader", { name: "Type" })).toBeVisible();
    await expect(compare.getByRole("rowheader", { name: "Check-in" })).toBeVisible();
  });

  test("Add flights opens the edit form at Extras; the Flight extra adds an outbound flight to the page and removing it takes the flight off again", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const title = `Hotel flight extra ${unique("x")}`;
    const deal = await apiQuoteOfType(page, agency, client.id, userId, await typeId("Hotel Only"), { primaryAccommodation: HOTEL_BLOCK(agency) }, title);

    await openHoliday(page, client.id, "quote", deal.quoteId);
    await expect(page.getByTestId("holiday-trip-notice-add-flights")).toBeVisible();
    await expect(page.getByTestId("trip-stop-outbound")).toHaveCount(0);
    await page.getByTestId("holiday-trip-notice-add-flights").click();

    let drawer = page.getByTestId("quote-edit-drawer");
    await expect(drawer).toBeVisible();
    const extras = drawer.getByTestId("drawer-section-extras");
    await expect(extras).toBeInViewport();
    await expect(drawer.getByTestId("extra-flight")).toHaveCount(0);
    await extras.getByTestId("button-add-extra-flight").click();
    await expect(extras.getByTestId("button-add-extra-flight")).toHaveCount(0);
    const flight = drawer.getByTestId("extra-flight");
    await expect(flight).toBeVisible();
    await fillLeg(page, flight.getByTestId("drawer-flight-outbound"), OUT);
    await expect(flight.getByTestId("drawer-flight-inbound")).toBeVisible();

    await saveEdit(page, drawer, deal.quoteId);
    expect(await count("quote_flights", "quote_id", deal.quoteId)).toBe(1);

    await expect(page.getByTestId("trip-stop-outbound")).toBeVisible();
    await expect(page.getByTestId("holiday-trip-notice-add-flights")).toHaveCount(0);

    // Take the Flight extra off again.
    drawer = await openEditQuoteDrawer(page);
    await expect(drawer.getByTestId("extra-flight")).toBeVisible();
    await drawer.getByTestId("button-remove-extra-flight").click();
    await expect(drawer.getByTestId("extra-flight")).toHaveCount(0);
    await expect(drawer.getByTestId("button-add-extra-flight")).toBeVisible();
    await saveEdit(page, drawer, deal.quoteId);
    expect(await count("quote_flights", "quote_id", deal.quoteId)).toBe(0);

    await expect(page.getByTestId("trip-stop-outbound")).toHaveCount(0);
    await expect(page.getByTestId("holiday-trip-notice-add-flights")).toBeVisible();
  });

  test("Add transfer on the notice also opens the edit form at Extras", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiQuoteOfType(page, agency, client.id, userId, await typeId("Hotel Only"), { primaryAccommodation: HOTEL_BLOCK(agency) }, `Hotel transfer ${unique("t")}`);
    await openHoliday(page, client.id, "quote", deal.quoteId);
    await page.getByTestId("holiday-trip-notice-add-transfer").click();
    const drawer = page.getByTestId("quote-edit-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("drawer-section-extras")).toBeInViewport();
  });
});

/* ------------------------------ 3-4. Flight Only ---------------------------- */

async function openFlightOnlyDrawer(page: Page, clientId: string, title: string): Promise<Locator> {
  const drawer = await openCreateQuoteDrawer(page, clientId);
  await drawer.getByTestId("input-drawer-title").fill(title);
  await setTypeAndWait(page, drawer, "flight-only", "Flight Only");

  for (const id of ["drawer-overview", "drawer-section-travel", "drawer-section-flights", "drawer-section-extras", "drawer-section-tags"]) {
    await expect(drawer.getByTestId(id), id).toBeVisible();
  }
  await expect(drawer.getByTestId("drawer-section-hotel")).toHaveCount(0);
  // Flight Only has no Destination block and no Hotel section: the place comes from the outbound arrival airport.
  await expect(drawer.getByTestId("drawer-section-destination")).toHaveCount(0);
  // No nights, no transfer type; the Flight add-on is only for Hotel Only.
  const travel = drawer.getByTestId("drawer-section-travel");
  await expect(travel.getByLabel("Nights")).toHaveCount(0);
  await expect(travel.getByText("Transfer", { exact: true })).toHaveCount(0);
  await expect(drawer.getByTestId("button-add-extra-flight")).toHaveCount(0);

  await pickDate(page, drawer.getByLabel("Travel Date"), "2027-08-02");
  await fillLeg(page, drawer.getByTestId("drawer-flight-outbound"), OUT);
  await drawer.getByTestId("drawer-costing-price").fill("600");
  return drawer;
}

test.describe("Flight Only quote", () => {
  test("a return trip saves both flights and the details page shows the journey with the return facts", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const title = `Flight only return ${unique("f")}`;
    const drawer = await openFlightOnlyDrawer(page, client.id, title);
    await fillLeg(page, drawer.getByTestId("drawer-flight-inbound"), BACK);
    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Quote created");

    const q = await savedQuote(title);
    expect(q.holiday_type_id).toBe(await typeId("Flight Only"));
    expect(await count("quote_flights", "quote_id", q.id)).toBe(2);
    expect(await count("quote_accomodation", "quote_id", q.id)).toBe(0);
    expect(q.num_of_nights).toBe(7); // worked out from the two flight dates

    await openHoliday(page, client.id, "quote", q.id);
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Flight only");
    await expect(page.getByTestId("holiday-hero-per-person")).toContainText("· flight only");
    const facts = page.getByTestId("holiday-facts-card");
    await expect(facts.getByTestId("holiday-fact-departure-airport")).toContainText(REF.airport.name);
    await expect(facts.getByTestId("holiday-fact-arrival-airport")).toContainText(REF.airport2.name);
    await expect(facts.getByTestId("holiday-fact-outbound-date")).toBeVisible();
    // The time rows only need to appear: the clock value shown depends on the time zone of the machine running the server.
    await expect(facts.getByTestId("holiday-fact-outbound-time")).toBeVisible();
    await expect(facts.getByTestId("holiday-fact-flight-number")).toContainText("BA123");
    await expect(facts.getByTestId("holiday-fact-return-date")).toBeVisible();
    await expect(facts.getByTestId("holiday-fact-return-time")).toBeVisible();
    await expect(facts.getByTestId("holiday-fact-return-flight-number")).toContainText("BA124");
    await expect(facts.getByTestId("holiday-fact-passengers")).toBeVisible();

    await expect(page.getByTestId("holiday-trip-costings-tab-trip")).toHaveText("The journey");
    await expect(page.getByTestId("trip-stop-outbound")).toBeVisible();
    await expect(page.getByTestId("trip-stop-inbound")).toBeVisible();
    await expect(page.getByTestId("holiday-trip-notice")).toContainText("No hotel in this quote.");
    await expect(page.getByTestId("holiday-trip-notice-add-hotel")).toBeVisible();
    await expect(page.getByTestId("holiday-link-kind-badge").first()).toHaveText("FLIGHT");
  });

  test("there is no Destination block or Hotel section, and the destination fact shows the outbound arrival airport", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const title = `Flight only place ${unique("d")}`;
    const drawer = await openFlightOnlyDrawer(page, client.id, title);
    await expect(drawer.getByTestId("drawer-section-destination")).toHaveCount(0);
    await expect(drawer.getByTestId("drawer-section-hotel")).toHaveCount(0);
    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Quote created");
    const q = await savedQuote(title);

    await openHoliday(page, client.id, "quote", q.id);
    await expect(page.getByTestId("holiday-facts-card").getByTestId("holiday-fact-destination")).toContainText(REF.airport2.name);
    await expect(page.getByTestId("holiday-hero")).toContainText(REF.airport2.name);
  });

  test("a one-way trip (outbound only) saves, with no return facts and no inbound stop", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const title = `Flight only one way ${unique("o")}`;
    const drawer = await openFlightOnlyDrawer(page, client.id, title);
    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Quote created");

    const q = await savedQuote(title);
    expect(q.holiday_type_id).toBe(await typeId("Flight Only"));
    expect(await count("quote_flights", "quote_id", q.id)).toBe(1);

    await openHoliday(page, client.id, "quote", q.id);
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Flight only");
    await expect(page.getByTestId("holiday-hero-strip")).toContainText("One way");
    const facts = page.getByTestId("holiday-facts-card");
    await expect(facts.getByTestId("holiday-fact-flight-number")).toContainText("BA123");
    for (const key of ["return-date", "return-time", "return-flight-number"]) {
      await expect(facts.getByTestId(`holiday-fact-${key}`), key).toHaveCount(0);
    }
    await expect(page.getByTestId("trip-stop-outbound")).toBeVisible();
    await expect(page.getByTestId("trip-stop-inbound")).toHaveCount(0);
  });
});

/* ------------------------------ 5. Type switching --------------------------- */

/** A Package Holiday quote with both a hotel and return flights. */
async function packageWithFlightsAndHotel(page: Page) {
  const { agency, userId, client } = await agentWithClient(page);
  const title = `Switch ${unique("s")}`;
  const deal = await apiQuoteOfType(
    page,
    agency,
    client.id,
    userId,
    agency.ref.packageType,
    {
      primaryAccommodation: HOTEL_BLOCK(agency, 3),
      outboundFlight: { departing_airport_id: agency.ref.airport, arrival_airport_id: agency.ref.airport2, departure_date_time: "2027-06-14T07:30:00", arrival_date_time: "2027-06-14T11:45:00", flight_number: "ORIG1" },
      inboundFlight: { departing_airport_id: agency.ref.airport2, arrival_airport_id: agency.ref.airport, departure_date_time: "2027-06-21T12:30:00", arrival_date_time: "2027-06-21T16:45:00", flight_number: "ORIG2" },
    },
    title,
  );
  expect(await count("quote_flights", "quote_id", deal.quoteId)).toBe(2);
  expect(await count("quote_accomodation", "quote_id", deal.quoteId)).toBe(1);
  return { agency, client, ...deal };
}

test.describe("changing the holiday type of a saved quote", () => {
  test("Package to Hotel Only asks first; Cancel keeps Package; confirming and saving removes the flights", async ({ page }) => {
    const d = await packageWithFlightsAndHotel(page);
    await openHoliday(page, d.client.id, "quote", d.quoteId);
    const drawer = await openEditQuoteDrawer(page);
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Package Holiday");
    await expect(drawer.getByTestId("drawer-section-flights")).toBeVisible();

    await pickType(page, drawer, "hotel-only");
    const dialog = page.getByTestId("type-switch-confirm");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Change to Hotel only?");
    // The message names everything the save will remove (here the flights).
    await expect(dialog).toContainText(/The flights.* on this quote will be removed when you save./);
    await page.getByTestId("type-switch-cancel").click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Package Holiday");
    await expect(drawer.getByTestId("drawer-section-flights")).toBeVisible();

    await pickType(page, drawer, "hotel-only");
    await expect(dialog).toBeVisible();
    await page.getByTestId("type-switch-confirm-change").click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Hotel Only");
    await expect(drawer.getByTestId("drawer-section-flights")).toHaveCount(0);

    await saveEdit(page, drawer, d.quoteId);

    expect(await count("quote_flights", "quote_id", d.quoteId)).toBe(0);
    expect(await count("quote_accomodation", "quote_id", d.quoteId)).toBe(1);
    expect((await queryRows<{ holiday_type_id: string }>(`select holiday_type_id from quote_table where id = $1`, [d.quoteId]))[0].holiday_type_id).toBe(await typeId("Hotel Only"));
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Hotel only");
    await expect(page.getByTestId("trip-stop-outbound")).toHaveCount(0);
    await expect(page.getByTestId("trip-stop-inbound")).toHaveCount(0);
    await expect(page.getByTestId("trip-stop-stay-checkin")).toBeVisible();
  });

  test("Package to Flight Only asks first; Cancel keeps Package; confirming and saving removes the hotel", async ({ page }) => {
    const d = await packageWithFlightsAndHotel(page);
    await openHoliday(page, d.client.id, "quote", d.quoteId);
    const drawer = await openEditQuoteDrawer(page);
    await expect(drawer.getByTestId("drawer-section-hotel")).toBeVisible();

    await pickType(page, drawer, "flight-only");
    const dialog = page.getByTestId("type-switch-confirm");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Change to Flight only?");
    // The message names everything the save will remove (the hotel, and the resort when one is chosen).
    await expect(dialog).toContainText(/The hotel.* on this quote will be removed when you save./);
    await page.getByTestId("type-switch-cancel").click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Package Holiday");
    await expect(drawer.getByTestId("drawer-section-hotel")).toBeVisible();

    await pickType(page, drawer, "flight-only");
    await expect(dialog).toBeVisible();
    await page.getByTestId("type-switch-confirm-change").click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Flight Only");
    await expect(drawer.getByTestId("drawer-section-hotel")).toHaveCount(0);
    await expect(drawer.getByTestId("drawer-section-destination")).toHaveCount(0);

    await saveEdit(page, drawer, d.quoteId);

    expect(await count("quote_accomodation", "quote_id", d.quoteId)).toBe(0);
    expect(await count("quote_flights", "quote_id", d.quoteId)).toBe(2);
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Flight only");
    await expect(page.getByTestId("trip-stop-outbound")).toBeVisible();
    await expect(page.getByTestId("holiday-trip-notice")).toContainText("No hotel in this quote.");
  });

  test("a quote with nothing to lose switches straight away, with no confirmation", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, userId, { title: `Bare ${unique("b")}` });
    await openHoliday(page, client.id, "quote", deal.quoteId);
    const drawer = await openEditQuoteDrawer(page);
    await pickType(page, drawer, "hotel-only");
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Hotel Only");
    await expect(page.getByTestId("type-switch-confirm")).toHaveCount(0);
  });
});

/* -------------------------------- 6. Booking -------------------------------- */

test.describe("booking from a Hotel Only quote", () => {
  test("keeps the type, the star rating and its sections: the booking page and the edit form have no Flights", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiQuoteOfType(page, agency, client.id, userId, await typeId("Hotel Only"), { primaryAccommodation: HOTEL_BLOCK(agency, 4) }, `Hotel booking ${unique("k")}`);

    await openHoliday(page, client.id, "quote", deal.quoteId);
    await page.getByTestId("holiday-top-convert").click();
    const dialog = page.getByTestId("dialog-convert-booking");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("HAYS Ref").fill("HAY-1234567");
    await dialog.getByLabel(/^Supplier Ref/).fill("TUI 78451236");
    await dialog.getByRole("button", { name: "Confirm booking" }).click();
    await expect(dialog).toBeHidden();

    const booking = await dbBookingFor(deal.transactionId);
    expect(booking.holiday_type_id).toBe(await typeId("Hotel Only"));
    const stars = await queryRows<{ star_rating: number | null }>(`select star_rating from booking_accomodation where booking_id = $1`, [booking.id]);
    expect(stars).toEqual([{ star_rating: 4 }]);

    await openHoliday(page, client.id, "booking", booking.id);
    await expect(page.getByTestId("holiday-hero-type-badge")).toHaveText("Hotel only");
    await expect(page.getByRole("img", { name: "4 star hotel" })).toBeVisible();
    await expect(page.getByTestId("holiday-facts-card").getByTestId("holiday-fact-star-rating")).toContainText("4 star");
    await expect(page.getByTestId("holiday-trip-costings-tab-trip")).toHaveText("The stay");
    await expect(page.getByTestId("holiday-trip-notice")).toContainText("No flights or transfers in this booking.");

    await openActionsMenu(page);
    await page.getByRole("menuitem", { name: "Edit Booking" }).click();
    const edit = page.getByTestId("booking-edit-drawer");
    await expect(edit).toBeVisible();
    await expect(edit.getByTestId("select-holiday-type")).toContainText("Hotel Only");
    await expect(edit.getByTestId("drawer-section-hotel")).toBeVisible();
    await expect(edit.getByTestId("select-star-rating")).toContainText("4 stars");
    await expect(edit.getByTestId("drawer-section-flights")).toHaveCount(0);
    await expect(edit.getByTestId("drawer-section-extras").getByTestId("button-add-extra-flight")).toBeVisible();
  });
});

/* ------------------------- copy and re-save with flights ------------------------- */

const FLIGHT_BLOCKS = (agency: DealsAgency) => ({
  outboundFlight: { departing_airport_id: agency.ref.airport, arrival_airport_id: agency.ref.airport2, departure_date_time: "2027-06-14T07:30:00", arrival_date_time: "2027-06-14T11:45:00", flight_number: "EXT1" },
});

test.describe("Hotel Only quote with a Flight extra", () => {
  test("copying keeps the star rating and the flights", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiQuoteOfType(page, agency, client.id, userId, await typeId("Hotel Only"), { primaryAccommodation: HOTEL_BLOCK(agency, 4), ...FLIGHT_BLOCKS(agency) }, `Hotel copy src ${unique("c")}`);
    await openHoliday(page, client.id, "quote", deal.quoteId);
    await page.getByTestId("holiday-top-duplicate").click();
    const drawer = page.getByTestId("quote-create-drawer");
    await expect(drawer).toBeVisible();
    const copyTitle = `Hotel copy ${unique("k")}`;
    await drawer.getByTestId("input-drawer-title").fill(copyTitle);
    await expect(drawer.getByTestId("extra-flight")).toBeVisible();
    await expect(drawer.getByTestId("select-star-rating")).toContainText("4 stars");
    await drawer.getByTestId("form-drawer-submit").click();
    await expectToast(page, "A copy of this quote was made.");

    const copy = await savedQuote(copyTitle);
    expect(copy.id).not.toBe(deal.quoteId);
    expect(await count("quote_flights", "quote_id", copy.id)).toBe(1);
    const rows = await queryRows<{ star_rating: number | null }>(`select star_rating from quote_accomodation where quote_id = $1`, [copy.id]);
    expect(rows).toEqual([{ star_rating: 4 }]);
  });

  test("reopening and saving with only the price changed keeps the flights", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiQuoteOfType(page, agency, client.id, userId, await typeId("Hotel Only"), { primaryAccommodation: HOTEL_BLOCK(agency, 4), ...FLIGHT_BLOCKS(agency) }, `Hotel resave ${unique("r")}`);
    await openHoliday(page, client.id, "quote", deal.quoteId);
    const drawer = await openEditQuoteDrawer(page);
    await expect(drawer.getByTestId("extra-flight")).toBeVisible();
    await drawer.getByTestId("drawer-costing-price").fill("2100");
    await saveEdit(page, drawer, deal.quoteId);
    expect(await count("quote_flights", "quote_id", deal.quoteId)).toBe(1);
    const [q] = await queryRows<{ sales_price: string }>(`select sales_price from quote_table where id = $1`, [deal.quoteId]);
    expect(Number(q.sales_price)).toBe(2100);
    await expect(page.getByTestId("trip-stop-outbound")).toBeVisible();
  });
});

/* ------------------------------- 7. Enquiries ------------------------------- */

async function openEnquiryPopup(page: Page, clientId: string, label: "Hotel Only" | "Flight Only"): Promise<Locator> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-enquiry").click();
  const popup = page.getByTestId("enquiry-drawer");
  await expect(popup).toBeVisible();
  await expect(popup.getByTestId("select-holiday-type").getByRole("button", { name: "Package Holiday", exact: true })).toHaveAttribute("aria-pressed", "true");
  await pressChip(popup.getByTestId("select-holiday-type"), label);
  return popup;
}

test.describe("enquiry pop-up for the new types", () => {
  test("Hotel Only hides the departure airport and saves without one", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const title = `Hotel only enquiry ${unique("e")}`;
    const popup = await openEnquiryPopup(page, client.id, "Hotel Only");
    await expect(popup.getByTestId("chips-departure-airport")).toHaveCount(0);
    // The hotel fields are still there.
    for (const id of ["select-enquiry-accommodation", "select-board-basis", "select-star-rating"]) {
      await expect(popup.getByTestId(id), id).toBeVisible();
    }

    await popup.getByTestId("input-enquiry-title").fill(title);
    await chooseSearchable(page, popup.getByTestId("select-enquiry-destination"), "Majorca", { multi: true });
    await pickDate(page, popup.getByTestId("input-travel-date"), "2027-09-03");
    await popup.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Enquiry created successfully");
    await expect(page.getByTestId("enquiry-drawer")).toBeHidden();

    const [row] = await queryRows<{ id: string; holiday_type_id: string }>(`select id, holiday_type_id from enquiry_table where title = $1`, [title]);
    expect(row.holiday_type_id).toBe(await typeId("Hotel Only"));
    expect(await queryRows(`select 1 from enquiry_departure_airport where enquiry_id = $1`, [row.id])).toHaveLength(0);
  });

  test("Flight Only hides accommodation and board basis, keeps the departure airport and saves it", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const title = `Flight only enquiry ${unique("e")}`;
    const popup = await openEnquiryPopup(page, client.id, "Flight Only");
    for (const id of ["select-enquiry-accommodation", "select-board-basis"]) {
      await expect(popup.getByTestId(id), id).toHaveCount(0);
    }
    await expect(popup.getByTestId("chips-departure-airport")).toBeVisible();

    await popup.getByTestId("input-enquiry-title").fill(title);
    await chooseSearchable(page, popup.getByTestId("select-enquiry-destination"), "Majorca", { multi: true });
    await pickDate(page, popup.getByTestId("input-travel-date"), "2027-09-03");

    await pressChip(popup.getByTestId("chips-departure-airport"), /Newcastle/);
    await popup.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Enquiry created successfully");
    await expect(page.getByTestId("enquiry-drawer")).toBeHidden();

    const [row] = await queryRows<{ id: string; holiday_type_id: string }>(`select id, holiday_type_id from enquiry_table where title = $1`, [title]);
    expect(row.holiday_type_id).toBe(await typeId("Flight Only"));
    expect(await queryRows(`select 1 from enquiry_departure_airport where enquiry_id = $1`, [row.id])).toHaveLength(1);
  });
});

test.describe("enquiry type switching", () => {
  test("an existing package enquiry with an airport asks before changing to Hotel Only; Cancel keeps the type", async ({ page }) => {
    const { agency, userId, client } = await agentWithClient(page);
    const deal = await apiCreateEnquiry(page.request, agency, client.id, userId, { title: `Enq switch ${unique("s")}`, destinations: [agency.ref.destination], departureAirports: [agency.ref.airport] });
    await openHoliday(page, client.id, "enquiry", deal.enquiryId);
    await openActionsMenu(page);
    await page.getByRole("menuitem", { name: "Edit Enquiry" }).click();
    const popup = page.getByTestId("enquiry-drawer");
    await expect(popup).toBeVisible();
    const types = popup.getByTestId("select-holiday-type");
    await types.getByRole("button", { name: "Hotel Only", exact: true }).click();
    const dialog = page.getByTestId("type-switch-confirm");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Change to Hotel only?");
    await expect(dialog).toContainText("The departure airport on this enquiry will be removed when you save.");
    await page.getByTestId("type-switch-cancel").click();
    await expect(dialog).toBeHidden();
    await expect(types.getByRole("button", { name: "Package Holiday", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(popup.getByTestId("chips-departure-airport")).toBeVisible();
  });

  test("on a new enquiry switching type and back restores the hidden fields", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const popup = await openEnquiryPopup(page, client.id, "Hotel Only");
    await expect(popup.getByTestId("chips-departure-airport")).toHaveCount(0);
    await expect(page.getByTestId("type-switch-confirm")).toHaveCount(0);
    await pressChip(popup.getByTestId("select-holiday-type"), "Package Holiday");
    await expect(popup.getByTestId("chips-departure-airport")).toBeVisible();
    await pressChip(popup.getByTestId("select-holiday-type"), "Flight Only");
    await expect(popup.getByTestId("select-board-basis")).toHaveCount(0);
    await pressChip(popup.getByTestId("select-holiday-type"), "Package Holiday");
    await expect(popup.getByTestId("select-board-basis")).toBeVisible();
    await expect(popup.getByTestId("select-enquiry-accommodation")).toBeVisible();
  });
});

/* ------------------------------- 8. Regression ------------------------------ */

test.describe("Package Holiday quote form is unchanged", () => {
  test("still shows Flights and Hotel, the Transfer and flight fields, no Flight extra and no star rating; the picker offers all three types", async ({ page }) => {
    const { client } = await agentWithClient(page);
    const drawer = await openCreateQuoteDrawer(page, client.id);

    await expect(drawer.getByTestId("drawer-section-flights")).toBeVisible();
    await expect(drawer.getByTestId("drawer-section-hotel")).toBeVisible();
    await expect(drawer.getByTestId("drawer-section-destination")).toHaveCount(0);
    await expect(drawer.getByTestId("button-add-extra-flight")).toHaveCount(0);
    await expect(drawer.getByTestId("select-star-rating")).toHaveCount(0);
    const travel = drawer.getByTestId("drawer-section-travel");
    await expect(travel.getByLabel("Nights")).toBeVisible();
    for (const label of ["Transfer", "Flight meals", "Pre-booked seats"]) {
      await expect(travel.getByText(label, { exact: true }), label).toBeVisible();
    }

    await drawer.getByTestId("select-holiday-type").click();
    for (const slug of ["package-holiday", "hotel-only", "flight-only"]) {
      await expect(page.getByTestId(`option-holiday-type-${slug}`), slug).toBeVisible();
    }
    // Hotel Only and back: the package sections return.
    await page.getByTestId("option-holiday-type-hotel-only").click();
    await expect(drawer.getByTestId("drawer-section-flights")).toHaveCount(0);
    await pickType(page, drawer, "package-holiday");
    await expect(drawer.getByTestId("select-holiday-type")).toContainText("Package Holiday");
    await expect(drawer.getByTestId("drawer-section-flights")).toBeVisible();
    await expect(drawer.getByTestId("button-add-extra-flight")).toHaveCount(0);
  });
});
