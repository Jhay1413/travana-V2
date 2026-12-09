import { describe, expect, it } from "vitest";
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import { buildTripExtras, buildTripStops, mergeTripItems } from "./trip-timeline";

type Leg = QuoteDisplay["flights"]["outbound"];

const leg = (parts: Partial<Leg> = {}): Leg => ({
  from: "",
  to: "",
  carrier: "",
  flightNo: "",
  depart: "",
  arrive: "",
  departDate: "",
  departTime: "",
  arriveDate: "",
  arriveTime: "",
  ...parts,
});

function display(parts: Partial<QuoteDisplay> = {}): QuoteDisplay {
  const base = {
    packageType: "Package",
    travelDate: "",
    returnDate: "",
    checkInDate: "",
    checkInTime: "",
    nights: 0,
    transferType: "",
    preBookedSeats: "",
    flightMeals: "No",
    destinationName: "Majorca",
    resortName: "",
    countryName: "",
    pets: 0,
    accommodation: { property: "", board: "", roomType: "", notes: "" },
    flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] },
    transfers: [],
    carHires: [],
    attractionTickets: [],
    loungePasses: [],
    airportParkings: [],
    extraAccommodations: [],
  };
  return { ...base, ...parts } as unknown as QuoteDisplay;
}

const holiday = (parts: Partial<QuoteDisplay> = {}) =>
  display({
    travelDate: "2026-11-02",
    returnDate: "2026-11-09",
    checkInDate: "2026-11-02",
    checkInTime: "15:00",
    nights: 7,
    transferType: "Private",
    resortName: "Alcudia",
    countryName: "Spain",
    accommodation: { property: "Hotel Bahia", board: "All Inclusive", roomType: "Junior Suite", notes: "" },
    flights: {
      outbound: leg({ from: "LGW", to: "PMI", flightNo: "BA2640", departDate: "2026-11-02", departTime: "06:15", arriveDate: "2026-11-02", arriveTime: "09:40" }),
      inbound: leg({ from: "PMI", to: "LGW", flightNo: "BA2641", departDate: "2026-11-09", departTime: "23:10", arriveDate: "2026-11-10", arriveTime: "01:50" }),
      outboundConnecting: [],
      inboundConnecting: [],
    },
    ...parts,
  });

describe("buildTripStops", () => {
  it("orders outbound, transfer, hotel, return", () => {
    const stops = buildTripStops(holiday());
    expect(stops.map((s) => s.kind)).toEqual(["outbound", "transfer", "hotel", "inbound"]);
    expect(stops.map((s) => s.tone)).toEqual(["out", "transfer", "hotel", "return"]);
  });

  it("describes the outbound flight and the hotel", () => {
    const [out, , hotel] = buildTripStops(holiday());
    expect(out).toMatchObject({ title: "LGW → PMI", route: { depart: "06:15", arrive: "09:40" } });
    expect(out).toMatchObject({ from: "LGW", to: "PMI", departTime: "06:15", arriveTime: "09:40" });
    expect(out!.lines).toContain("BA2640");
    expect(hotel).toMatchObject({ title: "Hotel Bahia", label: "Hotel check-in, 7 nights", pills: ["Junior Suite", "All Inclusive"] });
    expect(hotel!.lines).toContain("Alcudia, Spain");
    expect(hotel!.lines).toContain("7 nights");
  });

  it("flags a return flight that lands the next day", () => {
    const stops = buildTripStops(holiday());
    expect(stops.find((s) => s.kind === "inbound")!.landsNextDay).toBe(true);
    expect(stops.find((s) => s.kind === "outbound")!.landsNextDay).toBeUndefined();
  });

  it("does not flag a same-day return", () => {
    const q = holiday();
    q.flights.inbound.arriveDate = "2026-11-09";
    expect(buildTripStops(q).find((s) => s.kind === "inbound")!.landsNextDay).toBeUndefined();
  });

  it("falls back to the reversed outbound for an empty inbound leg", () => {
    const q = holiday();
    q.flights.inbound = leg();
    const inbound = buildTripStops(q).find((s) => s.kind === "inbound")!;
    expect(inbound.title).toBe("PMI → LGW");
    expect(inbound).toMatchObject({ from: "PMI", to: "LGW", departTime: "", arriveTime: "" });
    expect(inbound.sortKey.startsWith("2026-11-09#4")).toBe(true);
  });

  it("numbers connecting flights after the primary legs and sorts them by date", () => {
    const q = holiday();
    q.flights.outboundConnecting = [leg({ from: "PMI", to: "IBZ", departDate: "2026-11-02", departTime: "12:00" })];
    const stops = buildTripStops(q);
    const connecting = stops.find((s) => s.kind === "outbound-connecting")!;
    expect(connecting.label).toBe("Connecting flight 2");
    expect(stops.indexOf(connecting)).toBe(1);
  });

  it("skips the transfer for cruises and adds the embarkation", () => {
    const q = holiday({
      packageType: "Cruise",
      cruise: { cruiseLine: "MSC", ship: "Seaview", cabinType: "Balcony", cabinNumber: "", embarkation: "", debarkation: "", cruiseName: "Med Cruise", cruiseDate: "2026-11-02", preCruiseStay: 0, postCruiseStay: 0, itinerary: [] },
    });
    const kinds = buildTripStops(q).map((s) => s.kind);
    expect(kinds).not.toContain("transfer");
    expect(kinds).toContain("cruise-embarkation");
    expect(buildTripStops(q).find((s) => s.kind === "cruise-embarkation")).toMatchObject({ tone: "cruise", title: "Seaview", pills: ["Balcony"] });
  });

  it("uses the lodge branch for hot tub stays", () => {
    const q = holiday({ packageType: "Hot Tub Lodge", pets: 2, lodge: { name: "Oak", type: "Woodland Lodge", code: "W1" } });
    const stops = buildTripStops(q);
    expect(stops.map((s) => s.kind)).toEqual(["lodge-checkin", "lodge-arrival", "lodge-checkout"]);
    expect(stops[0]).toMatchObject({ tone: "lodge", title: "Woodland Lodge" });
    expect(stops[0]!.lines).toContain("2 pets");
    expect(stops[2]!.sortKey).toBe("2026-11-09#4#10:00");
  });

  it("sorts additional hotels by their own check-in and adds flight extras last", () => {
    const q = holiday({
      flightMeals: "Yes",
      extraAccommodations: [{ property: "Hotel Two", checkInDate: "2026-11-05", noOfNights: 1, board: "", roomType: "", tourOperatorName: "TUI" }],
    });
    const kinds = buildTripStops(q).map((s) => s.kind);
    expect(kinds).toEqual(["outbound", "transfer", "hotel", "hotel-extra", "inbound", "flight-extras"]);
    expect(buildTripStops(q).find((s) => s.kind === "hotel-extra")!.lines).toContain("1 night");
  });

  it("returns no stops for an empty quote", () => {
    expect(buildTripStops(display())).toEqual([]);
  });
});

describe("flight stops and transfer", () => {
  it("gives connecting legs structured from/to/times", () => {
    const q = holiday({
      flights: {
        outbound: leg({ from: "A", to: "B", departDate: "2026-11-02", departTime: "06:00", arriveTime: "07:00" }),
        inbound: leg(),
        outboundConnecting: [leg({ from: "B", to: "C", departDate: "2026-11-02", departTime: "08:00", arriveTime: "10:30" })],
        inboundConnecting: [],
      },
    });
    expect(buildTripStops(q).find((s) => s.kind === "outbound-connecting")).toMatchObject({ from: "B", to: "C", departTime: "08:00", arriveTime: "10:30" });
  });

  it("skips the transfer stop when the type is none", () => {
    expect(buildTripStops(holiday({ transferType: "None" })).some((s) => s.kind === "transfer")).toBe(false);
    expect(buildTripStops(holiday({ transferType: "none" })).some((s) => s.kind === "transfer")).toBe(false);
  });
});

describe("buildTripExtras", () => {
  it("sorts extras by date, pre-departure ones ahead of that day's flight", () => {
    const q = holiday({
      airportParkings: [{ parkingType: "Long stay", airportName: "LGW", parkingDate: "2026-11-02", duration: null, tourOperatorName: null }],
      attractionTickets: [{ ticketType: "Zoo", dateOfVisit: "2026-11-04", numberOfTickets: 2, tourOperatorName: null }],
      carHires: [{ pickUpLocation: "PMI", dropOffLocation: "PMI", pickUpTime: null, dropOffTime: null, noOfDays: 1, tourOperatorName: null }],
    });
    const kinds = mergeTripItems(buildTripStops(q), buildTripExtras(q)).map((s) => s.kind);
    expect(kinds).toEqual(["extra-parking", "outbound", "transfer", "hotel", "extra-ticket", "inbound", "extra-carhire"]);
  });

  it("builds sort keys from the date field", () => {
    const q = display({ loungePasses: [{ terminal: null, airportName: "LGW", dateOfUsage: "2026-11-02", note: null, tourOperatorName: null }] });
    expect(buildTripExtras(q)[0]!.sortKey.startsWith("2026-11-02#-#")).toBe(true);
  });

  it("is empty when there are no add-ons", () => {
    expect(buildTripExtras(display())).toEqual([]);
  });

  it("builds and sorts the add-ons by their own dates", () => {
    const q = display({
      transfers: [
        { pickUpLocation: "PMI", dropOffLocation: "Hotel", pickUpTime: "2026-11-09T10:00:00", dropOffTime: null, note: null, tourOperatorName: null },
        { pickUpLocation: "PMI", dropOffLocation: "Hotel", pickUpTime: "2026-11-02T10:00:00", dropOffTime: null, note: "Meet at arrivals", tourOperatorName: null },
      ],
      carHires: [{ pickUpLocation: "PMI", dropOffLocation: "PMI", pickUpTime: null, dropOffTime: null, noOfDays: 1, tourOperatorName: "Hertz" }],
      loungePasses: [{ terminal: "5", airportName: "Heathrow", dateOfUsage: "2026-11-02", note: null, tourOperatorName: null }],
    });
    const extras = buildTripExtras(q);
    expect(extras.map((e) => e.kind)).toEqual(["extra-transfer", "extra-transfer", "extra-carhire", "extra-lounge"]);
    expect(extras[0]!.lines).toContain("Meet at arrivals");
    expect(extras[2]!.lines).toContain("1 day");
    expect(extras[3]!.title).toBe("Heathrow · Terminal 5");
    expect(extras.every((e) => e.tone === "extra")).toBe(true);
  });
});

describe("buildTripStops: Hotel Only", () => {
  const hotelOnly = (parts: Partial<QuoteDisplay> = {}) =>
    display({
      packageType: "Hotel Only",
      travelDate: "2026-12-21",
      returnDate: "2026-12-22",
      checkInDate: "2026-12-21",
      checkInTime: "15:00",
      nights: 1,
      destinationName: "Dublin",
      resortName: "St Stephen’s Green",
      countryName: "Ireland",
      passengers: { adults: 2, children: 0, childAges: [] },
      passengersInfants: 0,
      accommodation: { property: "The Fitzwilliam Hotel", board: "Bed & Breakfast", roomType: "Deluxe Room", notes: "" },
      ...parts,
    });

  it("has check-in, your stay and check-out with the reference labels, tones and text", () => {
    const stops = buildTripStops(hotelOnly());
    expect(stops.map((s) => s.kind)).toEqual(["stay-checkin", "stay-nights", "stay-checkout"]);
    expect(stops.map((s) => s.tone)).toEqual(["hotel", "stay", "return"]);
    expect(stops.map((s) => s.label)).toEqual(["Hotel check-in", "Your stay, 1 night", "Hotel check-out"]);
    expect(stops[0]).toMatchObject({
      title: "The Fitzwilliam Hotel",
      lines: ["Mon 21 Dec 2026, from 15:00", "St Stephen’s Green, Dublin, Ireland"],
      pills: ["Deluxe Room", "Bed & Breakfast"],
    });
    expect(stops[1]!.title).toBe("2 Adults · Hotel");
    expect(stops[2]!.title).toBe("Tue 22 Dec 2026");
  });

  it("pluralises the stay and skips the time and passengers when missing", () => {
    const stops = buildTripStops(hotelOnly({ nights: 3, checkInTime: "", passengers: { adults: 0, children: 0, childAges: [] } }));
    expect(stops[0]!.lines[0]).toBe("Mon 21 Dec 2026");
    expect(stops[1]).toMatchObject({ label: "Your stay, 3 nights", title: "Hotel" });
    expect(stops[2]!.title).toBe("Thu 24 Dec 2026");
  });

  it("has no stops without any hotel details", () => {
    const q = hotelOnly({ nights: 0, travelDate: "", checkInDate: "", accommodation: { property: "", board: "", roomType: "", notes: "" } });
    expect(buildTripStops(q)).toEqual([]);
  });

  it("never invents a return flight from the return date, a transfer or a flight-extras note without flights", () => {
    const kinds = buildTripStops(hotelOnly({ transferType: "Private", flightMeals: "Yes" })).map((s) => s.kind);
    expect(kinds).toEqual(["stay-checkin", "stay-nights", "stay-checkout"]);
  });

  it("puts flights added as an extra in chronological position as normal flight stops", () => {
    const stops = buildTripStops(
      hotelOnly({
        flights: {
          outbound: leg({ from: "MAN", to: "DUB", flightNo: "FR1", departDate: "2026-12-21", departTime: "07:10", arriveDate: "2026-12-21", arriveTime: "08:20" }),
          inbound: leg({ from: "DUB", to: "MAN", flightNo: "FR2", departDate: "2026-12-22", departTime: "18:00", arriveDate: "2026-12-22", arriveTime: "19:10" }),
          outboundConnecting: [],
          inboundConnecting: [],
        },
      }),
    );
    expect(stops.map((s) => s.kind)).toEqual(["outbound", "stay-checkin", "stay-nights", "stay-checkout", "inbound"]);
    expect(stops[0]).toMatchObject({ from: "MAN", to: "DUB", departTime: "07:10", arriveTime: "08:20" });
  });

  it("keeps an extra hotel as the normal hotel-extra stop", () => {
    const extra = [{ property: "Second Hotel", checkInDate: "2026-12-22", noOfNights: 2, board: "Room Only", roomType: "", tourOperatorName: null }];
    expect(buildTripStops(hotelOnly({ extraAccommodations: extra })).map((s) => s.kind)).toContain("hotel-extra");
  });
});

describe("buildTripStops: Flight Only", () => {
  const flightOnly = (parts: Partial<QuoteDisplay> = {}) =>
    display({
      packageType: "Flight Only",
      travelDate: "2026-12-21",
      returnDate: "2026-12-28",
      nights: 7,
      transferType: "Private",
      flights: {
        outbound: leg({ from: "MAN", to: "TFS", flightNo: "BA1", departDate: "2026-12-21", departTime: "07:10" }),
        inbound: leg({ from: "TFS", to: "MAN", flightNo: "BA2", departDate: "2026-12-28", departTime: "16:45" }),
        outboundConnecting: [],
        inboundConnecting: [],
      },
      ...parts,
    });

  it("is the outbound and return flights only (no transfer, no hotel)", () => {
    expect(buildTripStops(flightOnly()).map((s) => s.kind)).toEqual(["outbound", "inbound"]);
  });

  it("lists outbound legs then inbound legs in order", () => {
    const q = flightOnly();
    q.flights.outboundConnecting = [leg({ from: "TFS", to: "LPA", departDate: "2026-12-21", departTime: "12:00" })];
    q.flights.inboundConnecting = [leg({ from: "LPA", to: "TFS", departDate: "2026-12-28", departTime: "20:00" })];
    expect(buildTripStops(q).map((s) => s.kind)).toEqual(["outbound", "outbound-connecting", "inbound", "inbound-connecting"]);
  });

  it("is a one-way journey when there is no return flight, even though a return date exists", () => {
    const q = flightOnly({ flights: { outbound: leg({ from: "MAN", to: "TFS", departDate: "2026-12-21" }), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } });
    expect(buildTripStops(q).map((s) => s.kind)).toEqual(["outbound"]);
  });

  it("renders an extra hotel as the normal hotel stop", () => {
    const extra = [{ property: "Hotel Sol", checkInDate: "2026-12-21", noOfNights: 7, board: "", roomType: "", tourOperatorName: null }];
    expect(buildTripStops(flightOnly({ extraAccommodations: extra })).map((s) => s.kind)).toEqual(["outbound", "hotel-extra", "inbound"]);
  });

  it("is empty with no flights and keeps meals/seats out without flights", () => {
    expect(buildTripStops(flightOnly({ flightMeals: "Yes", flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } }))).toEqual([]);
  });
});

describe("buildTripStops: package regression", () => {
  it("is exactly as before for a Package Holiday, an unknown type and an empty type", () => {
    for (const packageType of ["Package Holiday", "Something new", ""]) {
      const kinds = buildTripStops(holiday({ packageType })).map((s) => s.kind);
      expect(kinds).toEqual(["outbound", "transfer", "hotel", "inbound"]);
    }
  });

  it("still infers a return stop from the return date for a package (only the new types are strict)", () => {
    const q = holiday({ packageType: "Package Holiday", flights: { outbound: leg(), inbound: leg(), outboundConnecting: [], inboundConnecting: [] } });
    expect(buildTripStops(q).map((s) => s.kind)).toContain("inbound");
  });
});
