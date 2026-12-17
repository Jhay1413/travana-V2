import { describe, it, expect } from "vitest";
import { buildGenerateParams, type QuoteCardFieldsInput } from "./quote-card-fields";

function quote(overrides: Partial<QuoteCardFieldsInput>): QuoteCardFieldsInput {
  return { id: "q1", num_of_nights: 0, ...overrides };
}

describe("buildGenerateParams", () => {
  it("errors when the travel date is missing", () => {
    expect(buildGenerateParams(quote({ travel_date: null }))).toEqual({
      error: "Cannot generate post — travel date is missing",
    });
  });
  it("builds hot tub params from park fields and omits board/airport", () => {
    const params = buildGenerateParams(
      quote({
        quote_type: "hot_tub_break",
        travel_date: "2026-11-01",
        park_name: "Oakwood",
        park_location: "Devon",
        country_name: "UK",
        num_of_nights: 0,
        lodge_name: "Lodge 1",
        accommodations: [{ accomodation_name: "X", board_basis_name: "BB" }],
      }),
    );
    expect(params).toMatchObject({
      quoteId: "q1",
      title: "Holiday Deal",
      destination: "Oakwood, Devon",
      nights: 1,
      boardBasis: undefined,
      departureAirport: undefined,
      travelDate: "2026-11-01",
      lodgeName: "Lodge 1",
    });
  });
  it("uses country and destination plus board basis for a standard holiday", () => {
    const params = buildGenerateParams(
      quote({
        travel_date: "2026-11-01",
        title: "Sun",
        country_name: "Spain",
        destination_name: "Majorca",
        num_of_nights: 7,
        departing_airport_name: "LGW",
        accommodations: [{ accomodation_name: "H", board_basis_name: "All Inclusive" }],
      }),
    );
    expect(params).toMatchObject({
      destination: "Spain, Majorca",
      nights: 7,
      boardBasis: "All Inclusive",
      departureAirport: "LGW",
    });
  });
  it("prefers the outbound leg-zero airport", () => {
    const params = buildGenerateParams(
      quote({
        travel_date: "2026-11-01",
        flights: [
          { flight_type: "inbound", leg_order: 0, departing_airport_name: "PMI" },
          { flight_type: "outbound", leg_order: 0, departing_airport_name: "MAN" },
        ],
      }),
    );
    expect(params).toMatchObject({ departureAirport: "MAN" });
  });
});
