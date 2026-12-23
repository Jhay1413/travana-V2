import { describe, it, expect } from "vitest";
import { AKOYA_DEAL } from "./community-post-import.fixtures";
import { CRUISE_DEAL, HOT_TUB_DEAL } from "./community-post-import.kind-fixtures";
import { TUI_DEALS } from "./community-post-import.tui-fixtures";
import { extractDeals, importCommunityPostsSchema, parseImportDeal } from "./community-post-import.validator";

const deal = (over: Record<string, unknown> = {}) => ({ ...AKOYA_DEAL, ...over });

describe("importCommunityPostsSchema", () => {
  const parse = (body: unknown) => importCommunityPostsSchema.safeParse({ body });

  it("accepts one deal, an array, and { deals: [...] }", () => {
    expect(parse(AKOYA_DEAL).success).toBe(true);
    expect(parse([AKOYA_DEAL, AKOYA_DEAL]).success).toBe(true);
    expect(parse({ deals: [AKOYA_DEAL] }).success).toBe(true);
  });

  it("refuses an empty list and more than 50 deals", () => {
    expect(parse([]).success).toBe(false);
    expect(parse({ deals: [] }).success).toBe(false);
    expect(parse(Array.from({ length: 51 }, () => AKOYA_DEAL)).success).toBe(false);
    expect(parse(Array.from({ length: 50 }, () => AKOYA_DEAL)).success).toBe(true);
  });

  it("refuses a body that is not an object or array", () => {
    expect(parse("text").success).toBe(false);
    expect(parse(null).success).toBe(false);
  });
});

describe("extractDeals", () => {
  it("returns the deals in file order for each file shape", () => {
    expect(extractDeals(AKOYA_DEAL)).toEqual([AKOYA_DEAL]);
    expect(extractDeals([1, 2])).toEqual([1, 2]);
    expect(extractDeals({ deals: [3, 4] })).toEqual([3, 4]);
  });
});

describe("parseImportDeal", () => {
  it("reads the sample deal", () => {
    const parsed = parseImportDeal(AKOYA_DEAL);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.deal).toMatchObject({
      supplier: "easyJet holidays", hotelName: "Akoya Sanctuary Suites", hotelCode: "GRRH0136", starRating: 4, adultsOnly: true,
      country: "Greece", destination: "Rhodes", resort: "Faliraki", departureDate: "2028-09-23", nights: 7, adults: 2, children: 0,
      board: "Bed and Breakfast", transfer: "Shared transfer", roomSelected: "Bohemian Double Room", currency: "GBP", total: 1828,
    });
    expect(parsed.deal.outbound).toEqual({ flightNumber: "EZY5633", date: "2028-09-23", from: "Newcastle (NCL)", to: "Rhodes, Diagoras (RHO)", departs: "07:30", arrives: "13:45" });
    expect(parsed.deal.photos).toHaveLength(12);
  });

  it("puts hotel photos before room photos, https only, no repeats", () => {
    const parsed = parseImportDeal(deal({ images: { hotel_photos: ["https://a/1.jpg", "http://a/2.jpg", "https://a/1.jpg"], room_photos: ["https://a/r.jpg", 5] } }));
    expect(parsed.ok && parsed.deal.photos).toEqual(["https://a/1.jpg", "https://a/r.jpg"]);
  });

  it("makes the flights, room and images optional", () => {
    const { flights: _f, room: _r, images: _i, highlights: _h, ...rest } = AKOYA_DEAL;
    const parsed = parseImportDeal(rest);
    expect(parsed.ok && parsed.deal).toMatchObject({ outbound: null, inbound: null, roomSelected: null, photos: [], highlights: [] });
  });

  it("drops a flight date or time that is not in shape instead of failing the deal", () => {
    const parsed = parseImportDeal(deal({ flights: { outbound: { flight_number: "X1", date: "soon", from: "A (AAA)", departs: "7am", arrives: "9:05" } } }));
    expect(parsed.ok && parsed.deal.outbound).toMatchObject({ date: null, departs: null, arrives: "09:05" });
  });

  it("defaults the passengers to 2 adults and 0 children, and the currency to GBP", () => {
    const parsed = parseImportDeal(deal({ trip: { departure_date: "2028-09-23", nights: 7 }, price: { total: 100 } }));
    expect(parsed.ok && parsed.deal).toMatchObject({ adults: 2, children: 0, currency: "GBP" });
  });

  it.each([
    ["no deal object", "text", "The deal must be an object"],
    ["no hotel name", deal({ hotel: {} }), "hotel.name"],
    ["no supplier", deal({ source: {} }), "source.supplier"],
    ["bad departure date", deal({ trip: { departure_date: "23/09/2028", nights: 7 } }), "departure_date"],
    ["no nights", deal({ trip: { departure_date: "2028-09-23" } }), "nights"],
    ["no price", deal({ price: { currency: "GBP" } }), "price.total"],
    ["price as text", deal({ price: { total: "1828" } }), "price.total"],
  ])("fails %s with a message naming the field", (_label, item, text) => {
    const parsed = parseImportDeal(item);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain(text);
  });
});


describe("parseImportDeal deal_type and notes", () => {
  const parse = (over: Record<string, unknown>) => parseImportDeal(deal(over));

  it("accepts each supported type, trimmed and case-insensitive", () => {
    expect(parse({ deal_type: " package holiday " })).toMatchObject({ ok: true, deal: { dealType: "Package Holiday" } });
    expect(parse({ deal_type: "HOTEL ONLY" })).toMatchObject({ ok: true, deal: { dealType: "Hotel Only" } });
    expect(parse({})).toMatchObject({ ok: true, deal: { dealType: null } });
  });
  it("names the missing cruise and lodge fields", () => {
    expect(parse({ deal_type: "Cruise Package" })).toEqual({ ok: false, error: "cruise.cruise_line is required" });
    expect(parse({ deal_type: "hot tub break" })).toEqual({ ok: false, error: "lodge.park_name is required" });
    expect(parseImportDeal({ ...CRUISE_DEAL, cruise: { cruise_line: "Sample Cruises" } })).toEqual({ ok: false, error: "cruise.ship_name is required" });
    expect(parseImportDeal({ ...HOT_TUB_DEAL, lodge: { park_name: "Snainton Lodges" } })).toEqual({ ok: false, error: "lodge.lodge_name is required" });
  });
  it("needs hotel.name only for a hotel deal", () => {
    const { hotel: _hotel, ...noHotel } = AKOYA_DEAL;
    expect(parseImportDeal(noHotel)).toEqual({ ok: false, error: "hotel.name is required" });
    expect(parseImportDeal({ ...noHotel, deal_type: "Hotel Only" })).toEqual({ ok: false, error: "hotel.name is required" });
    expect(parseImportDeal(CRUISE_DEAL).ok).toBe(true);
    expect(parseImportDeal(HOT_TUB_DEAL).ok).toBe(true);
  });
  it("reads a cruise deal: title, itinerary, stay hotels and flights", () => {
    const parsed = parseImportDeal(CRUISE_DEAL);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.deal).toMatchObject({ title: "Western Med Escape", hotelName: "Sample Serenade", lodge: null, dealType: "Cruise Package", nights: 7, flightsIgnored: false });
    expect(parsed.deal.cruise).toMatchObject({ cruiseLine: "Sample Cruises", shipName: "Sample Serenade", cabinType: "Balcony", preHotel: { name: "Harbour View Hotel", nights: 1 } });
    expect(parsed.deal.cruise?.itinerary).toEqual([
      { day: 1, date: "2027-06-12", port: "Barcelona", arrive: null, depart: "17:00" },
      { day: 2, date: "2027-06-13", port: null, arrive: null, depart: null },
      { day: 3, date: "2027-06-14", port: "Marseille", arrive: "08:00", depart: "18:00" },
    ]);
    expect(parsed.deal.outbound?.from).toBe("Manchester (MAN)");
  });
  it("titles a cruise without a title '<ship> cruise' and drops bad itinerary rows and stays", () => {
    const parsed = parseImportDeal({ ...CRUISE_DEAL, cruise: { cruise_line: "L", ship_name: "Ship One", itinerary: [{ day: "x" }, { day: 2, date: "bad", depart: "25:99" }], pre_cruise_hotel: { name: "H", nights: 0 } } });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.deal.title).toBe("Ship One cruise");
    expect(parsed.deal.cruise?.itinerary).toEqual([{ day: 2, date: null, port: null, arrive: null, depart: null }]);
    expect(parsed.deal.cruise?.preHotel).toBeNull();
  });
  it("reads a hot tub deal: title, lodge, UK default country, pets, no flights", () => {
    const parsed = parseImportDeal(HOT_TUB_DEAL);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.deal).toMatchObject({ title: "Lumiere VIP, Snainton Lodges", hotelName: "Lumiere VIP", country: "United Kingdom", outbound: null, inbound: null, flightsIgnored: true });
    expect(parsed.deal.lodge).toMatchObject({ parkName: "Snainton Lodges", lodgeName: "Lumiere VIP", lodgeCode: "LP27928", bedrooms: 2, sleeps: 4, pets: 1, hotTub: true });
    const noPets = parseImportDeal({ ...HOT_TUB_DEAL, lodge: { park_name: "P", lodge_name: "L", pets_allowed: false } });
    expect(noPets.ok && noPets.deal.lodge?.pets).toBe(0);
    const kept = parseImportDeal({ ...HOT_TUB_DEAL, destination: { country: "Wales" } });
    expect(kept.ok && kept.deal.country).toBe("Wales");
  });
  it("names the field for any other value", () => {
    expect(parse({ deal_type: "Villa" })).toEqual({ ok: false, error: "deal_type: must be one of Package Holiday, Hotel Only, Cruise Package, Hot Tub Break" });
  });
  it("drops the flights of a Hotel Only deal and flags it", () => {
    const parsed = parse({ deal_type: "Hotel Only" });
    expect(parsed).toMatchObject({ ok: true, deal: { outbound: null, inbound: null, flightsIgnored: true } });
    expect(parse({ deal_type: "Hotel Only", flights: null })).toMatchObject({ ok: true, deal: { flightsIgnored: false } });
  });
  it("reads notes as optional trimmed text", () => {
    expect(parse({ notes: "  SALE £100 " })).toMatchObject({ ok: true, deal: { notes: "SALE £100" } });
    expect(parse({})).toMatchObject({ ok: true, deal: { notes: null } });
  });
  it("reads the trimmed TUI deals (no country, notes, deal_type)", () => {
    const parsed = TUI_DEALS.map((d) => parseImportDeal(d));
    expect(parsed.every((p) => p.ok)).toBe(true);
    expect(parsed[3]).toMatchObject({ deal: { country: null, destination: "Ibiza", notes: "SALE £100", dealType: "Package Holiday" } });
  });
});
