import { describe, expect, it } from "vitest";
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import {
  checkInIso,
  checkOutIso,
  compareCheckIn,
  flightOnlyPlace,
  heroVariant,
  hotelLocation,
  starRatingOf,
  tripNotice,
  tripTabLabel,
  variantSubtitle,
} from "./holiday-variant";

type Leg = QuoteDisplay["flights"]["outbound"];
const leg = (parts: Partial<Leg> = {}): Leg => ({
  from: "", to: "", carrier: "", flightNo: "", depart: "", arrive: "", departDate: "", departTime: "", arriveDate: "", arriveTime: "",
  ...parts,
});

function display(parts: Partial<QuoteDisplay> = {}): QuoteDisplay {
  const base = {
    packageType: "Hotel Only",
    quoteTitle: "Dublin night",
    travelDate: "2026-12-21",
    returnDate: "2026-12-22",
    checkInDate: "2026-12-21",
    checkInTime: "15:00",
    nights: 1,
    destination: "dest-1",
    destinationName: "Dublin",
    resortName: "St Stephen’s Green",
    countryName: "Ireland",
    passengers: { adults: 2, children: 0, childAges: [] },
    passengersInfants: 0,
    accommodation: { property: "The Fitzwilliam Hotel", board: "Bed & Breakfast", roomType: "Deluxe Room", notes: "" },
    flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] },
    transfers: [],
    extraAccommodations: [],
  };
  return { ...base, ...parts } as unknown as QuoteDisplay;
}

const withFlights = (parts: Partial<QuoteDisplay> = {}) =>
  display({
    flights: {
      outbound: leg({ from: "Manchester (MAN)", to: "Dublin (DUB)", flightNo: "FR123", departDate: "2026-12-21", departTime: "07:10" }),
      inbound: leg(),
      outboundConnecting: [],
      inboundConnecting: [],
    },
    ...parts,
  });

const flightOnly = (parts: Partial<QuoteDisplay> = {}) =>
  display({
    packageType: "Flight Only",
    accommodation: { property: "", board: "", roomType: "", notes: "" },
    checkInDate: "",
    checkInTime: "",
    resortName: "",
    flights: {
      outbound: leg({ from: "Manchester (MAN)", to: "Tenerife (TFS)", flightNo: "BA1", departDate: "2026-12-21", departTime: "07:10" }),
      inbound: leg({ from: "Tenerife (TFS)", to: "Manchester (MAN)", flightNo: "BA2", departDate: "2026-12-28", departTime: "16:45" }),
      outboundConnecting: [],
      inboundConnecting: [],
    },
    ...parts,
  });

describe("starRatingOf", () => {
  it("reads the primary hotel's whole-number rating", () => {
    expect(starRatingOf({ accommodations: [{ is_primary: false, star_rating: 2 }, { is_primary: true, star_rating: 4 }] })).toBe(4);
  });
  it("is null when unset, out of range or not a whole number", () => {
    expect(starRatingOf({ accommodations: [{ is_primary: true, star_rating: null }] })).toBeNull();
    expect(starRatingOf({ accommodations: [{ is_primary: true }] })).toBeNull();
    expect(starRatingOf({ accommodations: [{ is_primary: true, star_rating: 0 }] })).toBeNull();
    expect(starRatingOf({ accommodations: [{ is_primary: true, star_rating: 6 }] })).toBeNull();
    expect(starRatingOf({ accommodations: [{ is_primary: true, star_rating: 3.5 }] })).toBeNull();
    expect(starRatingOf({ accommodations: [] })).toBeNull();
    expect(starRatingOf({})).toBeNull();
  });
  it("falls back to the first hotel when none is flagged primary", () => {
    expect(starRatingOf({ accommodations: [{ is_primary: false, star_rating: 5 }] })).toBe(5);
  });
});

describe("check-in and check-out", () => {
  it("check-out is check-in plus nights", () => {
    expect(checkOutIso(display())).toBe("2026-12-22");
    expect(checkOutIso(display({ nights: 7 }))).toBe("2026-12-28");
  });
  it("rolls over month and year", () => {
    expect(checkOutIso(display({ checkInDate: "2026-12-30", nights: 3 }))).toBe("2027-01-02");
    expect(checkOutIso(display({ checkInDate: "2026-01-30", nights: 3 }))).toBe("2026-02-02");
  });
  it("falls back to the travel date for check-in", () => {
    expect(checkInIso(display({ checkInDate: "" }))).toBe("2026-12-21");
  });
  it("is null without nights or without any date", () => {
    expect(checkOutIso(display({ nights: 0 }))).toBeNull();
    expect(checkOutIso(display({ checkInDate: "", travelDate: "" }))).toBeNull();
  });
});

describe("hotelLocation", () => {
  it("joins resort, destination and country, skipping missing parts", () => {
    expect(hotelLocation(display())).toBe("St Stephen’s Green, Dublin, Ireland");
    expect(hotelLocation(display({ resortName: "" }))).toBe("Dublin, Ireland");
    expect(hotelLocation(display({ resortName: "", countryName: "" }))).toBe("Dublin");
    expect(hotelLocation(display({ resortName: "", destinationName: "", countryName: "" }))).toBe("");
  });
  it("shows a repeated neighbouring name once", () => {
    expect(hotelLocation(display({ resortName: "Dublin" }))).toBe("Dublin, Ireland");
  });
});

describe("heroVariant: Hotel Only", () => {
  it("builds badge, title, place, strip, star chip and price suffix", () => {
    const v = heroVariant(display(), 4, "2 Adults", "Dublin night");
    expect(v).toEqual({
      badge: { label: "Hotel only", icon: "bed" },
      title: "The Fitzwilliam Hotel",
      place: "St Stephen’s Green, Dublin, Ireland",
      stars: 4,
      strip: ["Check in Mon 21 Dec 2026, 15:00", "Check out Tue 22 Dec 2026", "1 night, Bed & Breakfast", "2 Adults"],
      chips: ["4 star"],
      priceSuffix: " · hotel only",
    });
  });
  it("has no star row or chip without a rating", () => {
    const v = heroVariant(display(), null, "2 Adults", "x");
    expect(v?.stars).toBeNull();
    expect(v?.chips).toEqual([]);
  });
  it("drops the time, the board and the passengers when missing", () => {
    const v = heroVariant(display({ checkInTime: "", accommodation: { property: "H", board: "", roomType: "", notes: "" }, nights: 3 }), null, null, "x");
    expect(v?.strip).toEqual(["Check in Mon 21 Dec 2026", "Check out Thu 24 Dec 2026", "3 nights"]);
  });
  it("falls back to the quote title without a hotel name", () => {
    expect(heroVariant(display({ accommodation: { property: "", board: "", roomType: "", notes: "" } }), null, null, "Dublin night")?.title).toBe("Dublin night");
  });
});

describe("heroVariant: Flight Only", () => {
  it("builds the route title, destination line and return strip", () => {
    const v = heroVariant(flightOnly(), null, "2 Adults", "x");
    expect(v?.badge).toEqual({ label: "Flight only", icon: "plane" });
    expect(v?.title).toBe("Manchester (MAN) to Tenerife (TFS)");
    expect(v?.place).toBe("Dublin, Ireland");
    expect(v?.stars).toBeNull();
    expect(v?.chips).toEqual([]);
    expect(v?.strip).toEqual(["Outbound Mon 21 Dec 2026, 07:10", "Return Mon 28 Dec 2026, 16:45", "2 Adults"]);
    expect(v?.priceSuffix).toBe(" · flight only");
  });
  it("says One way when there is no return flight", () => {
    const v = heroVariant(flightOnly({ flights: { outbound: leg({ from: "MAN", to: "TFS", departDate: "2026-12-21", departTime: "07:10" }), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } }), null, "2 Adults", "x");
    expect(v?.strip).toEqual(["Outbound Mon 21 Dec 2026, 07:10", "One way", "2 Adults"]);
  });
  it("shows no outbound or one-way text when there are no flights at all", () => {
    const v = heroVariant(flightOnly({ flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } }), null, "2 Adults", "Quote title");
    expect(v?.strip).toEqual(["2 Adults"]);
    expect(v?.title).toBe("Quote title");
  });
});

describe("heroVariant: other types", () => {
  it("is null so the hero renders as before", () => {
    expect(heroVariant(display({ packageType: "Package Holiday" }), 4, "2 Adults", "x")).toBeNull();
    expect(heroVariant(display({ packageType: "Hot Tub Break" }), null, null, "x")).toBeNull();
    expect(heroVariant(display({ packageType: "Cruise Package" }), null, null, "x")).toBeNull();
    expect(heroVariant(display({ packageType: "" }), null, null, "x")).toBeNull();
  });
});

describe("tab label and subtitle", () => {
  it("names the first tab by type", () => {
    expect(tripTabLabel("hotel-only")).toBe("The stay");
    expect(tripTabLabel("flight-only")).toBe("The journey");
    expect(tripTabLabel("package")).toBe("The Trip");
    expect(tripTabLabel("cruise")).toBe("The Trip");
  });
  it("Hotel Only: start to finish with the year on the end date", () => {
    expect(variantSubtitle(display(), "hotel-only")).toBe("Start to finish · Mon 21 Dec to Tue 22 Dec 2026 · 1 night");
    expect(variantSubtitle(display({ nights: 3 }), "hotel-only")).toBe("Start to finish · Mon 21 Dec to Thu 24 Dec 2026 · 3 nights");
  });
  it("Flight Only: outbound to return, or just the outbound for a one-way", () => {
    expect(variantSubtitle(flightOnly(), "flight-only")).toBe("Start to finish · Mon 21 Dec 2026 to Mon 28 Dec 2026");
    expect(variantSubtitle(flightOnly({ flights: { outbound: leg({ from: "A", departDate: "2026-12-21" }), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } }), "flight-only")).toBe("Start to finish · Mon 21 Dec 2026");
  });
  it("is null for other types", () => {
    expect(variantSubtitle(display(), "package")).toBeNull();
  });
});

describe("tripNotice", () => {
  const add = (n: ReturnType<typeof tripNotice>) => n?.buttons.map((b) => b.label);

  it("says \"in this booking\" for a booking", () => {
    expect(tripNotice(display(), "hotel-only", true, "booking")?.text).toBe("No flights or transfers in this booking.");
    expect(tripNotice(flightOnly(), "flight-only", true, "booking")?.text).toBe("No hotel in this booking.");
  });

  it("Hotel Only with no flights or transfers offers both", () => {
    const n = tripNotice(display(), "hotel-only", true);
    expect(n?.text).toBe("No flights or transfers in this quote.");
    expect(add(n)).toEqual(["Add flights", "Add transfer"]);
  });
  it("Hotel Only with flights only offers a transfer", () => {
    const n = tripNotice(withFlights(), "hotel-only", true);
    expect(n?.text).toBe("No transfers in this quote.");
    expect(add(n)).toEqual(["Add transfer"]);
  });
  it("Hotel Only with flights and a transfer has no notice", () => {
    const transfers = [{ pickUpLocation: "DUB", dropOffLocation: "Hotel", pickUpTime: null, dropOffTime: null, note: null, tourOperatorName: null }];
    expect(tripNotice(withFlights({ transfers }), "hotel-only", true)).toBeNull();
  });
  it("Hotel Only with a transfer but no flights offers flights", () => {
    const transfers = [{ pickUpLocation: "DUB", dropOffLocation: "Hotel", pickUpTime: null, dropOffTime: null, note: null, tourOperatorName: null }];
    const n = tripNotice(display({ transfers }), "hotel-only", true);
    expect(n?.text).toBe("No flights in this quote.");
    expect(add(n)).toEqual(["Add flights"]);
  });
  it("a return date alone does not count as a flight", () => {
    expect(tripNotice(display({ returnDate: "2026-12-22" }), "hotel-only", true)?.text).toBe("No flights or transfers in this quote.");
  });
  it("Flight Only with no hotel offers Add hotel", () => {
    const n = tripNotice(flightOnly(), "flight-only", true);
    expect(n?.text).toBe("No hotel in this quote.");
    expect(add(n)).toEqual(["Add hotel"]);
  });
  it("Flight Only with an extra hotel or a primary hotel has no notice", () => {
    const extra = [{ property: "Hotel X", checkInDate: "2026-12-21", noOfNights: 2, board: "", roomType: "", tourOperatorName: null }];
    expect(tripNotice(flightOnly({ extraAccommodations: extra }), "flight-only", true)).toBeNull();
    expect(tripNotice(flightOnly({ accommodation: { property: "Hotel Y", board: "", roomType: "", notes: "" } }), "flight-only", true)).toBeNull();
  });
  it("keeps the text but hides every button when read-only", () => {
    const n = tripNotice(display(), "hotel-only", false);
    expect(n?.text).toBe("No flights or transfers in this quote.");
    expect(n?.buttons).toEqual([]);
    expect(tripNotice(flightOnly(), "flight-only", false)?.buttons).toEqual([]);
  });
  it("is null for other types", () => {
    expect(tripNotice(display(), "package", true)).toBeNull();
    expect(tripNotice(display(), "cruise", true)).toBeNull();
  });
});

describe("compareCheckIn", () => {
  it("shows the date and the time", () => {
    expect(compareCheckIn({ checkInDate: "2026-12-21", checkInTime: "15:00" })).toBe("Mon 21 Dec, from 15:00");
  });
  it("shows just the date without a time", () => {
    expect(compareCheckIn({ checkInDate: "2026-12-21", checkInTime: "" })).toBe("Mon 21 Dec");
  });
  it("uses the empty convention without a primary hotel check-in", () => {
    expect(compareCheckIn({ checkInDate: "", checkInTime: "" })).toBe("Not set");
  });
});

describe("flightOnlyPlace", () => {
  const noHotel = (parts: Partial<QuoteDisplay> = {}) =>
    flightOnly({ destinationName: "", destination: "", countryName: "", ...parts });

  it("uses the hotel row's destination and country when there is one", () => {
    expect(flightOnlyPlace(flightOnly())).toEqual({ destination: "Dublin", country: "Ireland" });
  });
  it("falls back to the outbound arrival airport name, without a country", () => {
    expect(flightOnlyPlace(noHotel())).toEqual({ destination: "Tenerife (TFS)", country: "" });
  });
  it("is empty when nothing is known", () => {
    const q = noHotel({ flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } });
    expect(flightOnlyPlace(q)).toEqual({ destination: "", country: "" });
  });
  it("drives the hero place line", () => {
    expect(heroVariant(noHotel(), null, "2 Adults", "x")?.place).toBe("Tenerife (TFS)");
  });
});
