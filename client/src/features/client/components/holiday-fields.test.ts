import { describe, expect, it } from "vitest";
import type { EnquiryTable } from "@/features/quote/types";
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import { FIELD_ICONS } from "./holiday-field-icons";
import {
  buildEnquiryFields,
  buildQuoteLikeFields,
  formatBudgetType,
  formatQuotePassengers,
  transferPillLabel,
  joinNames,
  type FieldRowSpec,
} from "./holiday-fields";

function quote(over: Record<string, unknown> = {}): QuoteDisplay {
  return {
    travelDate: "2026-09-12",
    accommodation: { property: "Hotel Sol", roomType: "Sea view", board: "All Inclusive", notes: "" },
    transferType: "",
    flights: { outbound: { from: "Gatwick (LGW)" } },
    commissions: { tourOperator: "TUI" },
    passengers: { adults: 2, children: 1, childAges: [5] },
    passengersInfants: 1,
    nights: 7,
    leadSource: "GOOGLE_ADS",
    ...over,
  } as unknown as QuoteDisplay;
}

const flat = (f: { left: FieldRowSpec[]; right: FieldRowSpec[] }) => [...f.left, ...f.right];
const byKey = (rows: FieldRowSpec[], key: string) => rows.find((r) => r.key === key);

describe("formatQuotePassengers", () => {
  it("lists adults, children and infants with plurals", () => {
    expect(formatQuotePassengers(quote())).toBe("2 Adults, 1 Child, 1 Infant");
  });

  it("returns null when nobody is travelling", () => {
    expect(formatQuotePassengers(quote({ passengers: { adults: 0, children: 0, childAges: [] }, passengersInfants: 0 }))).toBeNull();
  });
});

describe("formatQuotePassengers child ages", () => {
  const withAges = (childAges: Array<number | null>, children = 2) => quote({ passengers: { adults: 2, children, childAges } });
  it("shows ages after the children count when asked", () => {
    expect(formatQuotePassengers(withAges([5, 8]), { withAges: true })).toBe("2 Adults, 2 Children (5, 8), 1 Infant");
  });
  it("skips null ages and omits the bracket when all are 0 or missing", () => {
    expect(formatQuotePassengers(withAges([null, 7]), { withAges: true })).toBe("2 Adults, 2 Children (7), 1 Infant");
    expect(formatQuotePassengers(withAges([0, 0]), { withAges: true })).toBe("2 Adults, 2 Children, 1 Infant");
    expect(formatQuotePassengers(withAges([]), { withAges: true })).toBe("2 Adults, 2 Children, 1 Infant");
  });
  it("keeps a real 0 alongside other ages", () => {
    expect(formatQuotePassengers(withAges([0, 6]), { withAges: true })).toBe("2 Adults, 2 Children (0, 6), 1 Infant");
  });
  it("drops ages beyond the number of children", () => {
    expect(formatQuotePassengers(withAges([5, 8, 11], 2), { withAges: true })).toBe("2 Adults, 2 Children (5, 8), 1 Infant");
    expect(formatQuotePassengers(withAges([5, 8], 1), { withAges: true })).toBe("2 Adults, 1 Child (5), 1 Infant");
  });
  it("leaves the plain form (hero) unchanged", () => {
    expect(formatQuotePassengers(withAges([5, 8]))).toBe("2 Adults, 2 Children, 1 Infant");
  });
  it("appears in the Holiday details row", () => {
    const rows = flat(buildQuoteLikeFields(quote({ packageType: "Package", passengers: { adults: 2, children: 1, childAges: [5] } })));
    expect(byKey(rows, "no-passengers")?.value).toBe("2 Adults, 1 Child (5), 1 Infant");
  });
});

describe("buildQuoteLikeFields", () => {
  it("shows only the eight package holiday facts, in order (no tour operator or lead source)", () => {
    const rows = flat(buildQuoteLikeFields(quote({ packageType: "Package Holiday" })));
    expect(rows.map((r) => r.key)).toEqual([
      "travel-date", "departure-airport", "hotel", "board-basis",
      "room-type", "no-nights", "no-passengers", "transfer-type",
    ]);
    expect(byKey(rows, "hotel")).toMatchObject({ icon: "hotel", label: "Hotel", value: "Hotel Sol" });
    expect(byKey(rows, "travel-date")?.value).toBe("12/09/2026");
    expect(byKey(rows, "no-nights")?.value).toBe("7 nights");
    expect(byKey(rows, "no-passengers")?.value).toBe("2 Adults, 1 Child (5), 1 Infant");
  });

  it("keeps the full set, incl. tour operator and lead source, for hot tub and cruise", () => {
    for (const packageType of ["Hot Tub Break", "Cruise Package"]) {
      const rows = flat(buildQuoteLikeFields(quote({ packageType })));
      expect(rows.map((r) => r.key)).toEqual([
        "travel-date", "hotel", "room-type", "board-basis", "transfer-type",
        "departure-airport", "tour-operator", "no-passengers", "no-nights", "lead-source",
      ]);
      expect(byKey(rows, "lead-source")?.value).toBe("Google Ads");
    }
  });

  it("defaults the transfer type and nulls missing values", () => {
    const rows = flat(buildQuoteLikeFields(quote({ accommodation: { property: "", roomType: "", board: "" }, travelDate: "" })));
    expect(byKey(rows, "transfer-type")?.value).toBe("Private Transfer");
    expect(byKey(rows, "hotel")?.value).toBeNull();
    expect(byKey(rows, "travel-date")?.value).toBeNull();
  });

  it("keeps a stored None transfer type visible in the labelled row", () => {
    const rows = flat(buildQuoteLikeFields(quote({ packageType: "Package", transferType: "None" })));
    expect(byKey(rows, "transfer-type")?.value).toBe("None");
  });

  it("uses a singular night label", () => {
    expect(byKey(flat(buildQuoteLikeFields(quote({ nights: 1 }))), "no-nights")?.value).toBe("1 night");
  });

  it("only uses icon keys that have a lucide mapping", () => {
    for (const row of flat(buildQuoteLikeFields(quote()))) expect(FIELD_ICONS[row.icon]).toBeDefined();
  });
});

describe("joinNames", () => {
  it("joins the truthy names and returns null when none", () => {
    expect(joinNames(["Spain", null, undefined, "Portugal"])).toBe("Spain, Portugal");
    expect(joinNames([null])).toBeNull();
    expect(joinNames(undefined)).toBeNull();
  });
});

describe("formatBudgetType", () => {
  it("maps PER_PERSON to pp, other types to a lower-case suffix and empty to nothing", () => {
    expect(formatBudgetType("PER_PERSON")).toBe("pp");
    expect(formatBudgetType("TOTAL")).toBe(" total");
    expect(formatBudgetType(null)).toBe("");
  });
});

function enquiry(over: Record<string, unknown> = {}): EnquiryTable {
  return {
    id: "e1",
    holiday_type_name: "Package Holiday",
    travel_date: "2026-09-12",
    adults: 2,
    children: 0,
    infants: 0,
    no_of_nights: 7,
    budget: "3000",
    budget_type: "PER_PERSON",
    destinations: [{ destination_name: "Spain" }],
    airports: [{ airport_name: "Gatwick" }],
    boardBases: [{ board_basis_name: "All Inclusive" }],
    status: "NEW",
    ...over,
  } as unknown as EnquiryTable;
}

describe("buildEnquiryFields", () => {
  it("shows the standard-holiday rows", () => {
    const rows = flat(buildEnquiryFields(enquiry(), "Sam Agent"));
    expect(byKey(rows, "destination")?.value).toBe("Spain");
    expect(byKey(rows, "departure-airport")?.value).toBe("Gatwick");
    expect(byKey(rows, "no-passengers")?.value).toBe("2 Adults");
    expect(byKey(rows, "no-nights")?.value).toBe("7 nights");
    expect(byKey(rows, "budget")?.value).toBe("£3,000pp");
    expect(byKey(rows, "assigned-agent")).toMatchObject({ icon: "user-round", value: "Sam Agent" });
  });

  it("hides standard-only rows for a cruise and shows cruise ones", () => {
    const rows = flat(
      buildEnquiryFields(
        enquiry({ holiday_type_name: "Cruise Package", cruiseLines: [{ cruise_line_name: "P&O" }], ports: [{ port_name: "Southampton" }] }),
        null,
      ),
    );
    expect(byKey(rows, "departure-airport")?.value).toBeNull();
    expect(byKey(rows, "departure-port")?.value).toBe("Southampton");
    expect(byKey(rows, "cruise-line")?.value).toBe("P&O");
    expect(byKey(rows, "travel-date")?.label).toBe("Cruise Date");
  });

  it("prefers flexible nights over the fixed count", () => {
    const rows = flat(buildEnquiryFields(enquiry({ flexible_nights: [7, 10] }), null));
    expect(byKey(rows, "no-nights")?.value).toBe("7, 10 nights");
  });

  it("only uses icon keys that have a lucide mapping", () => {
    for (const row of flat(buildEnquiryFields(enquiry(), null))) expect(FIELD_ICONS[row.icon]).toBeDefined();
  });
});

describe("transferPillLabel", () => {
  it("says No Transfers for None and blank, keeps real transfers", () => {
    expect(transferPillLabel("None")).toBe("No Transfers");
    expect(transferPillLabel(" none ")).toBe("No Transfers");
    expect(transferPillLabel("")).toBe("No Transfers");
    expect(transferPillLabel(null)).toBe("No Transfers");
    expect(transferPillLabel("Private Transfer")).toBe("Private Transfer");
  });
});

describe("buildQuoteLikeFields: Hotel Only", () => {
  const hotel = (over: Record<string, unknown> = {}) =>
    quote({
      packageType: "Hotel Only",
      travelDate: "2026-12-21",
      checkInDate: "2026-12-21",
      checkInTime: "15:00",
      nights: 1,
      destinationName: "Dublin",
      accommodation: { property: "The Fitzwilliam Hotel", roomType: "Deluxe Room", board: "Bed & Breakfast", notes: "" },
      passengers: { adults: 2, children: 0, childAges: [] },
      passengersInfants: 0,
      ...over,
    });

  it("shows exactly the ten facts in the reference order, with the reference icons and values", () => {
    const rows = flat(buildQuoteLikeFields(hotel(), 4));
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Hotel name", "The Fitzwilliam Hotel"],
      ["Destination", "Dublin"],
      ["Star rating", "4 star"],
      ["Board type", "Bed & Breakfast"],
      ["Room type", "Deluxe Room"],
      ["Check-in date", "Mon 21 Dec 2026"],
      ["Check-in time", "15:00"],
      ["Check-out date", "Tue 22 Dec 2026"],
      ["Nights", "1 night"],
      ["Passengers", "2 Adults"],
    ]);
    expect(rows.map((r) => r.icon)).toEqual(["bed-double", "map-pin", "star", "coffee", "key-round", "calendar-days", "clock", "log-out", "moon-star", "users"]);
    expect(buildQuoteLikeFields(hotel(), 4).right).toEqual([]);
  });

  it("has no country, resort, travel date, departure airport, transfer or flight facts", () => {
    const keys = flat(buildQuoteLikeFields(hotel(), 4)).map((r) => r.key);
    for (const banned of ["travel-date", "departure-airport", "transfer-type", "country", "resort", "no-nights", "hotel"]) expect(keys).not.toContain(banned);
  });

  it("leaves the star rating value empty without a rating", () => {
    expect(byKey(flat(buildQuoteLikeFields(hotel())), "star-rating")?.value).toBeNull();
    expect(byKey(flat(buildQuoteLikeFields(hotel(), null)), "star-rating")?.value).toBeNull();
  });

  it("leaves the check-in time empty when there is none", () => {
    expect(byKey(flat(buildQuoteLikeFields(hotel({ checkInTime: "" }), 4)), "check-in-time")?.value).toBeNull();
  });

  it("works out the check-out date across a month and year end", () => {
    const rows = flat(buildQuoteLikeFields(hotel({ checkInDate: "2026-12-30", nights: 3 }), 4));
    expect(byKey(rows, "check-out-date")?.value).toBe("Sat 2 Jan 2027");
    expect(byKey(rows, "nights")?.value).toBe("3 nights");
  });

  it("only uses icon keys that have a lucide mapping", () => {
    for (const row of flat(buildQuoteLikeFields(hotel(), 4))) expect(FIELD_ICONS[row.icon]).toBeDefined();
  });

  it("matches the type name regardless of case", () => {
    expect(flat(buildQuoteLikeFields(hotel({ packageType: " hotel only " }), 3)).map((r) => r.key)[0]).toBe("hotel-name");
  });
});

describe("buildQuoteLikeFields: Flight Only", () => {
  const leg = (over: Record<string, unknown>) => ({ from: "", to: "", flightNo: "", departDate: "", departTime: "", ...over });
  const flight = (over: Record<string, unknown> = {}) =>
    quote({
      packageType: "Flight Only",
      destinationName: "Tenerife",
      passengers: { adults: 2, children: 0, childAges: [] },
      passengersInfants: 0,
      flights: {
        outbound: leg({ from: "Manchester (MAN)", to: "Tenerife (TFS)", flightNo: "BA1", departDate: "2026-12-21", departTime: "07:10" }),
        inbound: leg({ from: "Tenerife (TFS)", to: "Manchester (MAN)", flightNo: "BA2", departDate: "2026-12-28", departTime: "16:45" }),
        outboundConnecting: [],
        inboundConnecting: [],
      },
      ...over,
    });

  it("lists the ten facts for a return flight", () => {
    const rows = flat(buildQuoteLikeFields(flight()));
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Departure airport", "Manchester (MAN)"],
      ["Arrival airport", "Tenerife (TFS)"],
      ["Destination", "Tenerife"],
      ["Outbound date", "Mon 21 Dec 2026"],
      ["Outbound time", "07:10"],
      ["Flight number", "BA1"],
      ["Return date", "Mon 28 Dec 2026"],
      ["Return time", "16:45"],
      ["Return flight number", "BA2"],
      ["Passengers", "2 Adults"],
    ]);
  });

  it("shows the arrival airport as the destination when there is no hotel destination, or no row when nothing is known", () => {
    const dest = (q: ReturnType<typeof flight>) => flat(buildQuoteLikeFields(q)).find((r) => r.key === "destination")?.value;
    expect(dest(flight({ destinationName: "" }))).toBe("Tenerife (TFS)");
    const none = flight({ destinationName: "", flights: { outbound: leg({ from: "MAN" }), inbound: leg({}), outboundConnecting: [], inboundConnecting: [] } });
    expect(dest(none) ?? null).toBeNull();
  });

  it("leaves out the three return facts for a one-way", () => {
    const oneWay = flight({ flights: { outbound: leg({ from: "MAN", to: "TFS", flightNo: "BA1", departDate: "2026-12-21", departTime: "07:10" }), inbound: leg({}), outboundConnecting: [], inboundConnecting: [] } });
    const keys = flat(buildQuoteLikeFields(oneWay)).map((r) => r.key);
    expect(keys).toEqual(["departure-airport", "arrival-airport", "destination", "outbound-date", "outbound-time", "flight-number", "passengers"]);
  });

  it("has no hotel, board or transfer facts and only known icons", () => {
    const rows = flat(buildQuoteLikeFields(flight()));
    for (const banned of ["hotel", "board-basis", "board-type", "room-type", "transfer-type", "no-nights"]) expect(rows.map((r) => r.key)).not.toContain(banned);
    for (const row of rows) expect(FIELD_ICONS[row.icon]).toBeDefined();
  });
});

describe("buildQuoteLikeFields: package regression", () => {
  it("is unchanged for a Package Holiday whatever the star rating argument", () => {
    const q = quote({ packageType: "Package Holiday" });
    expect(buildQuoteLikeFields(q, 5)).toEqual(buildQuoteLikeFields(q));
    expect(flat(buildQuoteLikeFields(q)).map((r) => r.key)).toEqual([
      "travel-date", "departure-airport", "hotel", "board-basis", "room-type", "no-nights", "no-passengers", "transfer-type",
    ]);
  });

  it("treats an unknown type like a package", () => {
    expect(flat(buildQuoteLikeFields(quote({ packageType: "Something new" }))).map((r) => r.key)).toContain("transfer-type");
    expect(flat(buildQuoteLikeFields(quote({ packageType: "" }))).map((r) => r.key)).toContain("departure-airport");
  });
});

describe("buildEnquiryFields: Hotel Only and Flight Only", () => {
  const withType = (holiday_type_name: string) =>
    enquiry({
      holiday_type_name,
      airports: [{ airport_name: "Manchester" }],
      boardBases: [{ board_basis_name: "Bed & Breakfast" }],
      resorts: [{ resort_name: "Temple Bar" }],
      accom_min_star_rating: "4",
    });
  const keysWithValue = (e: EnquiryTable) => flat(buildEnquiryFields(e, null)).filter((r) => r.value).map((r) => r.key);

  it("Hotel Only reuses the package layout without the departure airport", () => {
    const keys = keysWithValue(withType("Hotel Only"));
    expect(keys).not.toContain("departure-airport");
    expect(keys).toEqual(expect.arrayContaining(["board-basis", "star-rating", "resort", "no-passengers", "no-nights"]));
  });

  it("Flight Only reuses the package layout without accommodation or board facts", () => {
    const keys = keysWithValue(withType("Flight Only"));
    expect(keys).toContain("departure-airport");
    for (const banned of ["board-basis", "star-rating", "resort"]) expect(keys).not.toContain(banned);
  });

  it("Package Holiday still shows airport, board, stars and resort", () => {
    const keys = keysWithValue(withType("Package Holiday"));
    expect(keys).toEqual(expect.arrayContaining(["departure-airport", "board-basis", "star-rating", "resort"]));
  });
});
