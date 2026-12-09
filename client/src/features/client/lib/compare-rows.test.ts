import { describe, expect, it } from "vitest";
import type { Quote } from "@/features/quote/types";
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import { buildCompareColumn, cheapestIndex, compareDates, compareOutbound, compareViews, pickCompareQuotes } from "./compare-rows";

const FUTURE = "2999-01-01T00:00:00.000Z";
const PAST = "2000-01-01T00:00:00.000Z";

function quote(id: string, parts: Record<string, unknown> = {}): Quote {
  return {
    id,
    transaction_id: `t-${id}`,
    quote_status: "sent",
    date_expiry: FUTURE,
    date_created: "2026-10-01T00:00:00.000Z",
    ...parts,
  } as unknown as Quote;
}

describe("pickCompareQuotes", () => {
  it("returns the two newest other live quotes", () => {
    const quotes = [
      quote("a", { date_created: "2026-10-01T00:00:00.000Z" }),
      quote("b", { date_created: "2026-10-05T00:00:00.000Z" }),
      quote("c", { date_created: "2026-10-03T00:00:00.000Z" }),
      quote("d", { date_created: "2026-10-04T00:00:00.000Z" }),
    ];
    expect(pickCompareQuotes("a", quotes, new Set()).map((q) => q.id)).toEqual(["b", "d"]);
  });

  it("skips the current, expired, lost and booked quotes", () => {
    const quotes = [
      quote("cur"),
      quote("expired", { date_expiry: PAST }),
      quote("lost", { quote_status: "lost" }),
      quote("booked"),
      quote("ok"),
    ];
    expect(pickCompareQuotes("cur", quotes, new Set(["t-booked"])).map((q) => q.id)).toEqual(["ok"]);
  });

  it("is empty when there is nothing else", () => {
    expect(pickCompareQuotes("a", [quote("a")], new Set())).toEqual([]);
  });
});

describe("cheapestIndex", () => {
  it("finds the lowest price per person", () => {
    expect(cheapestIndex([{ pricePerPerson: 900 }, { pricePerPerson: 750 }, { pricePerPerson: 820 }])).toBe(1);
  });
  it("ignores zero and negative prices", () => {
    expect(cheapestIndex([{ pricePerPerson: 0 }, { pricePerPerson: 500 }, { pricePerPerson: -1 }])).toBe(1);
    expect(cheapestIndex([{ pricePerPerson: 0 }, { pricePerPerson: 0 }])).toBeNull();
  });
  it("gives ties to the first column", () => {
    expect(cheapestIndex([{ pricePerPerson: 600 }, { pricePerPerson: 600 }])).toBe(0);
  });
  it("handles no columns", () => {
    expect(cheapestIndex([])).toBeNull();
  });
});

describe("row text", () => {
  it("formats dates and nights", () => {
    expect(compareDates({ travelDate: "2026-11-02", nights: 7 })).toBe("02/11/2026 · 7 nights");
    expect(compareDates({ travelDate: "2026-11-02", nights: 1 })).toBe("02/11/2026 · 1 night");
    expect(compareDates({ travelDate: "", nights: 0 })).toBe("Not set");
  });
  it("describes the outbound airport", () => {
    const flights = (from: string) => ({ outbound: { from } }) as unknown as Parameters<typeof compareOutbound>[0]["flights"];
    expect(compareOutbound({ flights: flights("Gatwick") })).toBe("depart from Gatwick");
    expect(compareOutbound({ flights: flights("") })).toBe("Not set");
  });
  it("describes the client's views", () => {
    const now = new Date("2026-10-21T12:00:00Z");
    expect(compareViews(undefined, now)).toBe("Not opened");
    expect(compareViews({ viewCount: 0, lastViewedAt: null }, now)).toBe("Not opened");
    expect(compareViews({ viewCount: 3, lastViewedAt: "2026-10-19T12:00:00Z" }, now)).toBe("3 views, last 2 days ago");
    expect(compareViews({ viewCount: 2, lastViewedAt: null }, now)).toBe("2 views");
    expect(compareViews({ viewCount: 1, lastViewedAt: "2026-10-21T09:00:00Z" }, now)).toBe("1 view, last 3 hours ago");
  });
});

describe("buildCompareColumn: Type and Check-in rows", () => {
  const display = (parts: Record<string, unknown> = {}) =>
    ({
      id: "q1",
      quoteTitle: "Dublin night",
      destinationName: "Dublin",
      countryName: "Ireland",
      commissions: { price: 320 },
      pricePerPerson: 160,
      travelDate: "2026-12-21",
      nights: 1,
      packageType: "Hotel Only",
      checkInDate: "2026-12-21",
      checkInTime: "15:00",
      accommodation: { board: "Bed & Breakfast" },
      flights: { outbound: { from: "" } },
      ...parts,
    }) as unknown as QuoteDisplay;
  const column = (q: QuoteDisplay) => buildCompareColumn(q, { imageUrl: null, views: null, isCurrent: true });

  it("Flight Only place: hotel destination first, else the arrival airport", () => {
    const flightOnly = (parts: Record<string, unknown>) => display({ packageType: "Flight Only", ...parts } as Partial<QuoteDisplay>);
    expect(column(flightOnly({ destinationName: "Dublin", countryName: "Ireland" })).place).toBe("Dublin, Ireland");
    expect(column(flightOnly({ destinationName: "", countryName: "", flights: { outbound: { from: "MAN", to: "Tenerife (TFS)" } } })).place).toBe("Tenerife (TFS)");
  });

  it("labels the type of each kind", () => {
    expect(column(display()).type).toBe("Hotel only");
    expect(column(display({ packageType: "Flight Only" })).type).toBe("Flight only");
    expect(column(display({ packageType: "Package Holiday" })).type).toBe("Flights and hotel");
    expect(column(display({ packageType: "Hot Tub Break" })).type).toBe("Hot tub break");
    expect(column(display({ packageType: "Cruise Package" })).type).toBe("Cruise");
    expect(column(display({ packageType: "" })).type).toBe("Flights and hotel");
  });

  it("shows the check-in date and time of the primary hotel", () => {
    expect(column(display()).checkIn).toBe("Mon 21 Dec, from 15:00");
    expect(column(display({ checkInTime: "" })).checkIn).toBe("Mon 21 Dec");
  });

  it("shows the empty convention when there is no primary hotel check-in (e.g. Flight Only)", () => {
    expect(column(display({ packageType: "Flight Only", checkInDate: "", checkInTime: "" })).checkIn).toBe("Not set");
  });

  it("leaves the existing columns untouched", () => {
    const c = column(display());
    expect(c).toMatchObject({ total: 320, pricePerPerson: 160, board: "Bed & Breakfast", outbound: "Not set" });
    expect(c.dates).toBe(compareDates({ travelDate: "2026-12-21", nights: 1 }));
  });
});
