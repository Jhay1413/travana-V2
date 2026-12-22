import { describe, expect, it } from "vitest";
import { countryForm, destinationForm, hotelForm, placePayload, resortForm } from "./place-forms";
import { emptyPlaceForm } from "./travel-data";
import type { TravelCountryRow, TravelDestinationNode, TravelHotelRow, TravelResortRow } from "../types";

const USAGE = { quotes: 0, bookings: 0, enquiries: 0 };

describe("forms from rows", () => {
  it("fills a country form, blank where the row has no value", () => {
    const row: TravelCountryRow = {
      id: "c", name: "Spain", code: "ES", currency: null, passportRule: "3 months", isActive: false,
      destinationCount: 0, resortCount: 0, hotelCount: 0, hotelsMissingDetails: 0, airportCount: 0, usage: USAGE,
    };
    expect(countryForm(row)).toMatchObject({ name: "Spain", code: "ES", currency: "", passportRule: "3 months", isActive: false });
  });

  it("fills destination, resort and hotel forms", () => {
    const dest: TravelDestinationNode = {
      id: "d", name: "Lanzarote", type: "Beach", countryId: "c", isActive: true, airports: [{ id: "a1", code: "ACE", name: "Lanzarote" }],
      resortCount: 0, hotelCount: 0, hotelsMissingDetails: 0, usage: USAGE, resorts: [],
    };
    const resort: TravelResortRow = { id: "r", name: "Playa Blanca", destinationId: "d", transferMinutes: 0, isActive: true, hotelCount: 0, hotelsMissingDetails: 0, usage: USAGE };
    const hotel: TravelHotelRow = {
      id: "h", name: "Sol", description: null, starRating: 4, isActive: true, accommodationTypeId: null, accommodationTypeName: null,
      resortId: "r", resortName: null, destinationId: null, destinationName: null, countryId: null, countryName: null,
      boardBasisIds: ["b1"], roomTypeIds: ["r1", "r2"], usage: USAGE,
    };
    expect(destinationForm(dest)).toMatchObject({ type: "Beach", airportIds: ["a1"] });
    expect(resortForm(resort).transferMinutes).toBe("0");
    expect(hotelForm(hotel)).toMatchObject({ stars: 4, boardBasisIds: ["b1"], roomTypeIds: ["r1", "r2"] });
  });
});

describe("placePayload", () => {
  it("needs a name", () => {
    expect(placePayload("country", emptyPlaceForm(), null)).toEqual({ ok: false, error: "Give it a name." });
  });

  it("builds a country body with blanks as null and the code upper-cased", () => {
    const result = placePayload("country", { ...emptyPlaceForm(), name: " Spain ", code: "es", passportRule: "3 months" }, null);
    expect(result).toEqual({
      ok: true,
      payload: { level: "country", body: { country_name: "Spain", country_code: "ES", currency: null, passport_rule: "3 months", is_active: true } },
    });
  });

  it("sends the destination's airports and parent country", () => {
    const result = placePayload("destination", { ...emptyPlaceForm(), name: "Lanzarote", airportIds: ["a1"], isActive: false }, "c1");
    expect(result).toMatchObject({ ok: true, payload: { level: "destination", body: { name: "Lanzarote", country_id: "c1", airport_ids: ["a1"], is_active: false, type: null } } });
  });

  it("rejects a bad transfer time and sends null when blank", () => {
    expect(placePayload("resort", { ...emptyPlaceForm(), name: "Playa", transferMinutes: "2000" }, "d1").ok).toBe(false);
    expect(placePayload("resort", { ...emptyPlaceForm(), name: "Playa" }, "d1")).toMatchObject({ ok: true, payload: { body: { transfer_minutes: null, destination_id: "d1" } } });
  });

  it("sends a hotel's stars (0 = none = null) and its board and room ticks", () => {
    const form = { ...emptyPlaceForm(), name: "Sol", stars: 0, boardBasisIds: ["b1"], roomTypeIds: [] };
    expect(placePayload("hotel", form, "r1")).toMatchObject({
      ok: true,
      payload: { level: "hotel", body: { name: "Sol", resorts_id: "r1", star_rating: null, board_basis_ids: ["b1"], room_type_ids: [] } },
    });
    expect(placePayload("hotel", { ...form, stars: 5 }, "r1")).toMatchObject({ payload: { body: { star_rating: 5 } } });
  });
});
