import { describe, expect, it } from "vitest";
import {
  EMPTY_FLIGHT_FIELDS,
  flightDirectionFilled,
  flightOnlyNights,
  hasFlightData,
  hasHotelData,
  hasTransferData,
  shouldSeedFlightExtra,
  starRatingToForm,
  holidayFieldFlags,
  scopePayloadForKind,
  starRatingToApi,
  typeSwitchWarning,
  withMinimumNights,
  type HolidayScopeValues,
} from "./holiday-kind-rules";

const values = (over: Partial<HolidayScopeValues> = {}): HolidayScopeValues => ({
  nights: 7,
  flightExtra: false,
  starRating: "",
  accommodationId: "",
  boardBasisId: "",
  roomType: "",
  resort: "",
  checkInDate: "",
  checkInTime: "",
  transferType: "None",
  preBookedSeats: "",
  flightMeals: "No",
  ...EMPTY_FLIGHT_FIELDS,
  ...over,
});

describe("flightOnlyNights", () => {
  it("is the whole days between the two departure dates", () => {
    expect(flightOnlyNights("2026-07-01", "2026-07-08")).toBe(7);
    expect(flightOnlyNights("2026-12-30", "2027-01-02")).toBe(3);
  });
  it("is 0 when either date is missing, invalid or the return is before", () => {
    expect(flightOnlyNights("2026-07-01", "")).toBe(0);
    expect(flightOnlyNights("", "2026-07-08")).toBe(0);
    expect(flightOnlyNights("nope", "2026-07-08")).toBe(0);
    expect(flightOnlyNights("2026-07-08", "2026-07-01")).toBe(0);
    expect(flightOnlyNights("2026-07-01", "2026-07-01")).toBe(0);
  });
});

describe("holidayFieldFlags", () => {
  it("hotel only hides transfer and flight extras until the Flight extra is added", () => {
    expect(holidayFieldFlags("hotel-only", false)).toEqual({ showNights: true, showTransfer: false, showFlightExtras: false, offerFlightExtra: true, showStarRating: true });
    expect(holidayFieldFlags("hotel-only", true).showFlightExtras).toBe(true);
  });
  it("flight only hides nights and transfer but keeps meals and seats", () => {
    expect(holidayFieldFlags("flight-only", false)).toEqual({ showNights: false, showTransfer: false, showFlightExtras: true, offerFlightExtra: false, showStarRating: false });
  });
  it("existing kinds are unchanged", () => {
    expect(holidayFieldFlags("package", false)).toEqual({ showNights: true, showTransfer: true, showFlightExtras: true, offerFlightExtra: false, showStarRating: false });
    expect(holidayFieldFlags("hot-tub", false).showFlightExtras).toBe(false);
    expect(holidayFieldFlags("cruise", false).showFlightExtras).toBe(true);
  });
});

describe("data checks", () => {
  it("detects flight and hotel content", () => {
    expect(hasFlightData(values())).toBe(false);
    expect(hasFlightData(values({ inboundFlightNumber: "BA1" }))).toBe(true);
    expect(flightDirectionFilled(values({ outboundDepartDate: "2026-07-01" }), "inbound")).toBe(false);
    expect(hasHotelData(values())).toBe(false);
    expect(hasHotelData(values({ boardBasisId: "b" }))).toBe(true);
  });
});

describe("typeSwitchWarning", () => {
  it("asks when switching to Hotel Only with flights filled in", () => {
    expect(typeSwitchWarning("package", "hotel-only", values({ outboundDepartAirportId: "a" }), "quote")).toEqual({
      title: "Change to Hotel only?",
      body: "The flights on this quote will be removed when you save.",
    });
  });
  it("names everything the switch to Hotel Only will clear", () => {
    const v = values({ outboundDepartAirportId: "a", transferType: "Private Transfer", preBookedSeats: "2A", flightMeals: "Yes" });
    expect(typeSwitchWarning("package", "hotel-only", v, "quote")?.body).toBe(
      "The flights, pre-booked seats, flight meals and transfer type on this quote will be removed when you save.",
    );
    expect(typeSwitchWarning("package", "hotel-only", values({ transferType: "Shared Transfer" }), "booking")?.body).toBe(
      "The transfer type on this booking will be removed when you save.",
    );
    expect(typeSwitchWarning("package", "hotel-only", values({ preBookedSeats: "1A", flightMeals: "Yes" }), "quote")?.body).toBe(
      "The pre-booked seats and flight meals on this quote will be removed when you save.",
    );
  });
  it("keeps flights, seats and meals out of the list when the Flight extra is on", () => {
    const v = values({ flightExtra: true, outboundDepartAirportId: "a", preBookedSeats: "2A", transferType: "Seaplane" });
    expect(typeSwitchWarning("package", "hotel-only", v, "quote")?.body).toBe("The transfer type on this quote will be removed when you save.");
    expect(typeSwitchWarning("package", "hotel-only", values({ flightExtra: true, outboundDepartAirportId: "a" }), "quote")).toBeNull();
  });
  it("names the hotel and transfer type for Flight Only", () => {
    expect(typeSwitchWarning("package", "flight-only", values({ accommodationId: "x" }), "booking")).toEqual({
      title: "Change to Flight only?",
      body: "The hotel on this booking will be removed when you save.",
    });
    expect(typeSwitchWarning("package", "flight-only", values({ starRating: "4" }), "quote")?.body).toContain("hotel");
    expect(typeSwitchWarning("package", "flight-only", values({ checkInDate: "2026-07-01" }), "quote")?.body).toContain("hotel");
    expect(
      typeSwitchWarning("package", "flight-only", values({ accommodationId: "x", transferType: "Private Transfer" }), "quote")?.body,
    ).toBe("The hotel and transfer type on this quote will be removed when you save.");
  });
  it("does not ask when nothing is lost or the kind is unchanged", () => {
    expect(typeSwitchWarning("package", "hotel-only", values(), "quote")).toBeNull();
    expect(typeSwitchWarning("package", "flight-only", values(), "quote")).toBeNull();
    expect(typeSwitchWarning("hotel-only", "hotel-only", values({ outboundDepartAirportId: "a" }), "quote")).toBeNull();
    expect(typeSwitchWarning("hotel-only", "package", values({ outboundDepartAirportId: "a" }), "quote")).toBeNull();
  });
});

describe("hasTransferData / hasHotelData / shouldSeedFlightExtra / starRatingToForm", () => {
  it("treats None as no transfer", () => {
    expect(hasTransferData(values({ transferType: "None" }))).toBe(false);
    expect(hasTransferData(values({ transferType: "" }))).toBe(false);
    expect(hasTransferData(values({ transferType: "Seaplane" }))).toBe(true);
  });
  it("counts resort-free hotel fields", () => {
    expect(hasHotelData(values({ starRating: "3" }))).toBe(true);
    expect(hasHotelData(values({ checkInTime: "15:00" }))).toBe(true);
  });
  it("seeds the Flight extra only for a Hotel Only record that already has flights", () => {
    expect(shouldSeedFlightExtra("hotel-only", values({ outboundDepartAirportId: "a" }))).toBe(true);
    expect(shouldSeedFlightExtra("hotel-only", values())).toBe(false);
    expect(shouldSeedFlightExtra("hotel-only", values({ flightExtra: true, outboundDepartAirportId: "a" }))).toBe(false);
    expect(shouldSeedFlightExtra("package", values({ outboundDepartAirportId: "a" }))).toBe(false);
    expect(shouldSeedFlightExtra("flight-only", values({ outboundDepartAirportId: "a" }))).toBe(false);
  });
  it("maps the API star rating to the select value", () => {
    expect(starRatingToForm(4)).toBe("4");
    expect(starRatingToForm(null)).toBe("");
    expect(starRatingToForm(undefined)).toBe("");
    expect(starRatingToForm(9)).toBe("");
  });
});

describe("starRatingToApi", () => {
  it("maps 1-5 and treats anything else as unset", () => {
    expect(starRatingToApi("4")).toBe(4);
    expect(starRatingToApi("")).toBeNull();
    expect(starRatingToApi("0")).toBeNull();
    expect(starRatingToApi("6")).toBeNull();
    expect(starRatingToApi("2.5")).toBeNull();
  });
});

describe("withMinimumNights", () => {
  it("only lifts nights when enabled and below 1", () => {
    expect(withMinimumNights({ nights: 0 }, true).nights).toBe(1);
    expect(withMinimumNights({ nights: 5 }, true).nights).toBe(5);
    expect(withMinimumNights({ nights: 0 }, false).nights).toBe(0);
  });
});

describe("scopePayloadForKind", () => {
  const base = { title: "x", transfer_type: "Private Transfer", num_of_nights: 7 };
  it("returns the very same payload for existing kinds", () => {
    for (const kind of ["package", "hot-tub", "cruise"] as const) {
      expect(scopePayloadForKind(base, values(), kind, { mode: "edit", connectingLegs: true })).toBe(base);
    }
  });
  it("does not mutate the payload it is given", () => {
    const input = { ...base, outboundFlight: { a: 1 } };
    scopePayloadForKind(input, values(), "hotel-only", { mode: "edit", connectingLegs: true });
    expect(input.outboundFlight).toEqual({ a: 1 });
  });
});

describe("scopePayloadForKind with a baseline (existing record)", () => {
  const edit = { mode: "edit" as const, connectingLegs: true };
  const flights = { outboundDepartAirportId: "a", outboundArriveAirportId: "b", outboundDepartDate: "2026-07-01" };
  const full = { title: "x", transfer_type: "Seaplane", resort: "r", num_of_nights: 7, primaryAccommodation: { accomodation_id: "h" }, outboundFlight: { n: 1 }, inboundFlight: { n: 2 }, outboundConnectingLegs: [], inboundConnectingLegs: [], pre_booked_seats: "2A", flight_meals: true, country: "c" };

  it("existing Flight Only, price-only edit: nothing hidden is sent or nulled, nights untouched", () => {
    const baseline = values({ ...flights, accommodationId: "h" });
    const out = scopePayloadForKind(full, baseline, "flight-only", { ...edit, baseline, initialKind: "flight-only" }) as Record<string, unknown>;
    for (const key of ["primaryAccommodation", "transfer_type", "num_of_nights", "inboundFlight", "inboundConnectingLegs"]) {
      expect(out).not.toHaveProperty(key);
    }
    expect(out.outboundFlight).toEqual({ n: 1 });
    expect(out.country).toBe("c");
    expect(out.pre_booked_seats).toBe("2A");
  });

  it("existing Flight Only with a return still sends the derived nights", () => {
    const withReturn = { ...flights, inboundDepartDate: "2026-07-08", inboundDepartAirportId: "b" };
    const baseline = values(withReturn);
    const out = scopePayloadForKind(full, baseline, "flight-only", { ...edit, baseline, initialKind: "flight-only" }) as Record<string, unknown>;
    expect(out.num_of_nights).toBe(7);
    expect(out.inboundFlight).toEqual({ n: 2 });
  });

  it("existing Flight Only: clearing the return this session deletes it and sets 0 nights", () => {
    const baseline = values({ ...flights, inboundDepartDate: "2026-07-08", inboundDepartAirportId: "b" });
    const now = values(flights);
    const out = scopePayloadForKind(full, now, "flight-only", { ...edit, baseline, initialKind: "flight-only" }) as Record<string, unknown>;
    expect(out.inboundFlight).toBeNull();
    expect(out.inboundConnectingLegs).toEqual([]);
    expect(out.num_of_nights).toBe(0);
    expect(out).not.toHaveProperty("primaryAccommodation");
  });

  it("switching to Flight Only in this session clears everything hidden", () => {
    const baseline = values({ ...flights, accommodationId: "h" });
    const out = scopePayloadForKind(full, baseline, "flight-only", { ...edit, baseline, initialKind: "package" }) as Record<string, unknown>;
    expect(out.primaryAccommodation).toBeNull();
    expect(out.transfer_type).toBe("None");
    expect(out.pre_booked_seats).toBe("2A");
    expect(out.inboundFlight).toBeNull();
    expect(out.num_of_nights).toBe(0);
  });

  it("existing Hotel Only with flight rows, reopened with the Flight extra seeded: flights are not deleted", () => {
    const baseline = values({ ...flights, inboundDepartDate: "2026-07-08", inboundDepartAirportId: "b" });
    const now = { ...baseline, flightExtra: true };
    const out = scopePayloadForKind(full, now, "hotel-only", { ...edit, baseline, initialKind: "hotel-only" }) as Record<string, unknown>;
    expect(out.outboundFlight).toEqual({ n: 1 });
    expect(out.inboundFlight).toEqual({ n: 2 });
    expect(out).not.toHaveProperty("transfer_type");
    expect(out.pre_booked_seats).toBe("2A");
  });

  it("existing Hotel Only without flights: no delete signals and hidden scalars untouched", () => {
    const baseline = values();
    const out = scopePayloadForKind(full, baseline, "hotel-only", { ...edit, baseline, initialKind: "hotel-only" }) as Record<string, unknown>;
    for (const key of ["outboundFlight", "inboundFlight", "outboundConnectingLegs", "inboundConnectingLegs", "transfer_type", "pre_booked_seats", "flight_meals"]) {
      expect(out).not.toHaveProperty(key);
    }
  });

  it("existing Hotel Only: removing the Flight extra this session deletes the flights", () => {
    const baseline = values({ ...flights, inboundDepartDate: "2026-07-08", inboundDepartAirportId: "b" });
    const out = scopePayloadForKind(full, values(), "hotel-only", { ...edit, baseline, initialKind: "hotel-only" }) as Record<string, unknown>;
    expect(out.outboundFlight).toBeNull();
    expect(out.inboundFlight).toBeNull();
    expect(out.pre_booked_seats).toBeNull();
    expect(out.flight_meals).toBe(false);
  });

  it("existing Hotel Only with the extra on: emptying the return this session deletes only the return", () => {
    const baseline = values({ ...flights, inboundDepartDate: "2026-07-08" });
    const now = values({ ...flights, flightExtra: true });
    const out = scopePayloadForKind(full, now, "hotel-only", { ...edit, baseline, initialKind: "hotel-only" }) as Record<string, unknown>;
    expect(out.outboundFlight).toEqual({ n: 1 });
    expect(out.inboundFlight).toBeNull();
  });
});
