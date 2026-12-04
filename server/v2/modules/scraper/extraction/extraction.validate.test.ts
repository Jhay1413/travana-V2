import { describe, expect, it } from "vitest";
import { UI_STOP_WORDS, validateQuote, type ValidationContext } from "./extraction.validate";
import type { ScrapedQuoteJson } from "../../easyjet/easyjet.types";
import type { ExtractionSpec } from "./extraction.types";

// Always inside the validator's "yesterday .. +3 years" window, whenever the suite runs.
const FUTURE_TRAVEL_DATE = (() => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 60);
  return d.toISOString().slice(0, 10);
})();

// A minimally-complete, otherwise-clean quote. Every test below starts from
// this and mutates only the field(s) under test, so a failing assertion
// points at exactly the check that fired.
function baseQuote(overrides: Partial<ScrapedQuoteJson> = {}): ScrapedQuoteJson {
  return {
    source_url: "https://example.com/deal",
    scraped_at: "2026-09-05T00:00:00Z",
    tour_operator: "Example Holidays",
    travel_date: FUTURE_TRAVEL_DATE,
    no_of_nights: 7,
    adults: 2,
    children: 0,
    infants: 0,
    sales_price: 2000,
    price_per_person: 1000,
    currency: "GBP",
    discount: 0,
    tourist_tax_total: 0,
    promotion_code: "",
    promotion_discount: 0,
    country: "Spain",
    destination: "Costa Dorada",
    resort: "Salou",
    accommodation: "Hotel Regente",
    quote_title: "Hotel Regente",
    board_basis: "All Inclusive",
    room_type: "Double",
    check_in_date_time: FUTURE_TRAVEL_DATE,
    transfer_type: "Shared",
    hotel_description: "",
    hotel_images: [],
    room_images: [],
    flights: [],
    transfers: [],
    included_luggage: [],
    star_rating: "4",
    review_score: null,
    ...overrides,
  };
}

function ctx(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return { url: "https://example.internal/deal", text: "", ...overrides };
}

describe("validateQuote — money", () => {
  it("flags a zero sales_price as an error, never merely empty (failed price rule bug)", () => {
    const result = validateQuote(baseQuote({ sales_price: 0 }), ctx());
    expect(result.level).toBe("error");
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "PRICE_ZERO", level: "error" }));
  });

  it("flags a missing sales_price the same as zero", () => {
    const result = validateQuote(baseQuote({ sales_price: undefined as unknown as number }), ctx());
    expect(result.issues.some((i) => i.code === "PRICE_ZERO")).toBe(true);
  });

  it("does not flag PRICE_ZERO for a genuine non-zero price", () => {
    const result = validateQuote(baseQuote(), ctx());
    expect(result.issues.some((i) => i.code === "PRICE_ZERO")).toBe(false);
  });

  it("catches the Cunard bug: a per-person figure recorded as the total", () => {
    // 2 adults at £1,200pp should total ~£2,400, not £1,200.
    const quote = baseQuote({ sales_price: 1200, price_per_person: 1200, adults: 2 });
    const result = validateQuote(quote, ctx());
    expect(result.level).toBe("error");
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "PRICE_PARTY_MISMATCH", level: "error" }));
  });

  it("tolerates a small (<=5%) gap between sales_price and price_per_person x adults", () => {
    // 2 x 1000 = 2000; 2040 is a 2% gap (single supplement / rounding).
    const quote = baseQuote({ sales_price: 2040, price_per_person: 1000, adults: 2 });
    const result = validateQuote(quote, ctx());
    expect(result.issues.some((i) => i.code === "PRICE_PARTY_MISMATCH")).toBe(false);
  });

  it("flags a total cheaper than the per-person price", () => {
    const quote = baseQuote({ sales_price: 500, price_per_person: 1000, adults: 2 });
    const result = validateQuote(quote, ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "PRICE_BELOW_PER_PERSON", level: "error" }));
  });
});

describe("validateQuote — dates", () => {
  it("flags a non-ISO travel_date", () => {
    const result = validateQuote(baseQuote({ travel_date: "01/12/2026" }), ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "DATE_NOT_ISO", level: "error" }));
  });

  it("flags a travel_date more than 3 years in the future", () => {
    const future = new Date();
    future.setUTCFullYear(future.getUTCFullYear() + 5);
    const iso = future.toISOString().slice(0, 10);
    const result = validateQuote(baseQuote({ travel_date: iso }), ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "DATE_OUT_OF_RANGE", level: "error" }));
  });

  it("flags a travel_date far in the past", () => {
    const result = validateQuote(baseQuote({ travel_date: "2020-01-01" }), ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "DATE_OUT_OF_RANGE", level: "error" }));
  });

  it("accepts a travel_date within the plausible window and does not double-flag it as non-ISO", () => {
    const soon = new Date();
    soon.setUTCDate(soon.getUTCDate() + 30);
    const iso = soon.toISOString().slice(0, 10);
    const result = validateQuote(baseQuote({ travel_date: iso }), ctx());
    expect(result.issues.some((i) => i.code === "DATE_NOT_ISO" || i.code === "DATE_OUT_OF_RANGE")).toBe(false);
  });

  it("accepts yesterday (today - 1 day is the lower bound)", () => {
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const iso = yesterday.toISOString().slice(0, 10);
    const result = validateQuote(baseQuote({ travel_date: iso }), ctx());
    expect(result.issues.some((i) => i.code === "DATE_OUT_OF_RANGE")).toBe(false);
  });
});

describe("validateQuote — cross-field consistency", () => {
  it("flags no_of_nights disagreeing with the parsed itinerary's day count", () => {
    const itinerary = [1, 2, 3, 4].map((day) => ({ day, description: `Day ${day}` }));
    const quote = baseQuote({ no_of_nights: 7, itinerary });
    const result = validateQuote(quote, ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "NIGHTS_ITINERARY_MISMATCH", level: "warn" }));
  });

  it("does not flag when no_of_nights correctly equals itinerary days - 1", () => {
    const itinerary = [1, 2, 3, 4].map((day) => ({ day, description: `Day ${day}` }));
    const quote = baseQuote({ no_of_nights: 3, itinerary });
    const result = validateQuote(quote, ctx());
    expect(result.issues.some((i) => i.code === "NIGHTS_ITINERARY_MISMATCH")).toBe(false);
  });

  it("catches the Cunard bug: title says 28 nights, body says 27", () => {
    const quote = baseQuote({ no_of_nights: 27 });
    const result = validateQuote(
      quote,
      ctx({ title: "28-night Transatlantic Crossing", text: "This 27 nights sailing departs Southampton." }),
    );
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "NIGHTS_SOURCE_CONFLICT", level: "warn" }));
  });

  it("does not flag nights conflict when title and body agree", () => {
    const quote = baseQuote({ no_of_nights: 27 });
    const result = validateQuote(
      quote,
      ctx({ title: "27-night Transatlantic Crossing", text: "This 27 nights sailing departs Southampton." }),
    );
    expect(result.issues.some((i) => i.code === "NIGHTS_SOURCE_CONFLICT")).toBe(false);
  });

  it("does not flag nights conflict when only one source states a night count", () => {
    const quote = baseQuote({ no_of_nights: 27 });
    const result = validateQuote(quote, ctx({ title: "27-night Transatlantic Crossing", text: "A wonderful sailing." }));
    expect(result.issues.some((i) => i.code === "NIGHTS_SOURCE_CONFLICT")).toBe(false);
  });
});

// The RC drawer failure: a cruise checkout captured with its "View Ports"
// drawer collapsed had the whole day-by-day itinerary missing from `text`,
// and the deal imported with no itinerary — silently. Never fires without
// evidence the page actually has one, since a cruise summary page CAN
// legitimately print no day-by-day plan (Virgin Voyages).
describe("validateQuote — cruise itinerary missing", () => {
  it("flags a cruise whose spec declares an itineraryRegex but produced no itinerary", () => {
    const quote = baseQuote({ cruise_line: "Royal Caribbean", ship_name: "Freedom of the Seas", itinerary: [] });
    const spec = { version: 1, fields: {}, itineraryRegex: "Day\\s*(\\d+)[:\\s]+([^\\n]+)" } as ExtractionSpec;
    const result = validateQuote(quote, ctx({ spec }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "CRUISE_ITINERARY_MISSING", level: "warn" }));
  });

  it("flags a cruise whose captured text mentions an itinerary but none was extracted", () => {
    const quote = baseQuote({ cruise_line: "Royal Caribbean", ship_name: "Freedom of the Seas" });
    const result = validateQuote(quote, ctx({ text: "View Ports\nItinerary\nSee your full day-by-day plan." }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "CRUISE_ITINERARY_MISSING", level: "warn" }));
  });

  it("flags a cruise whose HEADINGS mention an itinerary even when the collapsed body text doesn't", () => {
    // This is the exact RC shape: the drawer's own heading survives collapse,
    // but the body text under it (which document.body.innerText also skips)
    // never reaches `text` at all.
    const quote = baseQuote({ cruise_line: "Royal Caribbean", ship_name: "Freedom of the Seas" });
    const result = validateQuote(quote, ctx({ text: "Leaving from\nSouthampton, England", headings: ["Freedom of the Seas", "Itinerary"] }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "CRUISE_ITINERARY_MISSING", level: "warn" }));
  });

  it("does not flag a cruise that already has an itinerary", () => {
    const itinerary = [1, 2, 3].map((day) => ({ day, description: `Day ${day}` }));
    const quote = baseQuote({ cruise_line: "Royal Caribbean", ship_name: "Freedom of the Seas", itinerary });
    const result = validateQuote(quote, ctx({ text: "Itinerary\nDay 1\nDay 2\nDay 3" }));
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_MISSING")).toBe(false);
  });

  it("does not flag a non-cruise deal with no itinerary", () => {
    const quote = baseQuote({ cruise_line: undefined });
    const result = validateQuote(quote, ctx({ text: "Itinerary details available on request." }));
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_MISSING")).toBe(false);
  });

  it("does not flag a cruise that legitimately has no day-by-day plan (Virgin Voyages' summary page)", () => {
    // No itineraryRegex declared, and nothing on the page mentions an
    // itinerary at all — the spec author never said this supplier prints one.
    const quote = baseQuote({ cruise_line: "Virgin Voyages", ship_name: "Valiant Lady" });
    const spec = { version: 1, fields: {} } as ExtractionSpec;
    const result = validateQuote(
      quote,
      ctx({ text: "Your Voyage\nSouthern Caribbean & Aruban Nights\n7 NIGHTS", spec }),
    );
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_MISSING")).toBe(false);
  });
});

// MSC's cruise-summary page states MORE ports than it renders: "Santa Cruz De
// Tenerife | Puerto Del Rosario | Funchal (+ 3)" — 3 in the DOM, 3 more the
// page itself says exist but that load only once "View itinerary" is opened.
// This is a DIFFERENT failure from CRUISE_ITINERARY_MISSING: the itinerary is
// non-empty and LOOKS complete, so the zero-row check never fires.
describe("validateQuote — cruise itinerary partial (the MSC '(+ N)' page)", () => {
  it("flags a cruise whose port list states more ports than were extracted", () => {
    const quote = baseQuote({
      cruise_line: "MSC Cruises",
      ship_name: "MSC Virtuosa",
      itinerary: [
        { day: 1, description: "Santa Cruz De Tenerife" },
        { day: 2, description: "Puerto Del Rosario" },
        { day: 3, description: "Funchal" },
      ],
    });
    const result = validateQuote(
      quote,
      ctx({ text: "Itinerary:\nSanta Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)" }),
    );
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: "CRUISE_ITINERARY_PARTIAL", level: "warn", field: "itinerary" }),
    );
  });

  it("does not flag a port list that declares no hidden ports", () => {
    const quote = baseQuote({
      cruise_line: "MSC Cruises",
      ship_name: "MSC Virtuosa",
      itinerary: [
        { day: 1, description: "Santa Cruz De Tenerife" },
        { day: 2, description: "Puerto Del Rosario" },
        { day: 3, description: "Funchal" },
      ],
    });
    const result = validateQuote(quote, ctx({ text: "Itinerary:\nSanta Cruz De Tenerife | Puerto Del Rosario | Funchal" }));
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_PARTIAL")).toBe(false);
  });

  it("never fires alongside CRUISE_ITINERARY_MISSING for the same page", () => {
    // Zero rows extracted at all — that belongs to CRUISE_ITINERARY_MISSING,
    // not this check, even though the page's port list states hidden ports.
    const quote = baseQuote({ cruise_line: "MSC Cruises", ship_name: "MSC Virtuosa", itinerary: [] });
    const result = validateQuote(
      quote,
      ctx({ text: "Itinerary:\nSanta Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)" }),
    );
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_MISSING")).toBe(true);
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_PARTIAL")).toBe(false);
  });

  it("does not flag a day/port-table itinerary that has nothing to do with a pipe-separated port list", () => {
    const itinerary = [1, 2, 3].map((day) => ({ day, description: `Day ${day}` }));
    const quote = baseQuote({ cruise_line: "Royal Caribbean", ship_name: "Freedom of the Seas", itinerary });
    const result = validateQuote(quote, ctx({ text: "Itinerary\nDay 1\nDay 2\nDay 3" }));
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_PARTIAL")).toBe(false);
  });

  it("does not flag a non-cruise deal", () => {
    const quote = baseQuote({ cruise_line: undefined, itinerary: undefined });
    const result = validateQuote(
      quote,
      ctx({ text: "Itinerary:\nSanta Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)" }),
    );
    expect(result.issues.some((i) => i.code === "CRUISE_ITINERARY_PARTIAL")).toBe(false);
  });
});

describe("validateQuote — prose detection", () => {
  it("catches TUI's Prague-fallback shape: a marketing sentence in an airport-name field", () => {
    const quote = baseQuote({
      flights: [
        {
          flight_number: "TOM123",
          flight_type: "outbound",
          departing_airport: "MAN",
          departing_airport_name: "Manchester",
          departure_date_time: "2026-12-01T10:00",
          arrival_airport: "AGP",
          arrival_airport_name: "to your hotel, and back to the airport at the end of your stay",
          arrival_date_time: "2026-12-01T13:00",
        },
      ],
    });
    const result = validateQuote(quote, ctx());
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "flights[0].arrival_airport_name" }),
    );
  });

  it("catches a marketing sentence in ship_name", () => {
    const quote = baseQuote({ ship_name: "our ships to make your voyage as comfortable as possible" });
    const result = validateQuote(quote, ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "ship_name" }));
  });

  it("catches a short stock phrase in accommodation via the word-count rule", () => {
    const quote = baseQuote({ accommodation: "Thrilling onboard activities" });
    const result = validateQuote(quote, ctx());
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "accommodation" }));
  });

  it("catches Carnival's IMPORTANT NOTICE title via the repeated-on-page rule", () => {
    const text = Array(5).fill("IMPORTANT NOTICE: rates are per person.").join(" ");
    const quote = baseQuote({ quote_title: "IMPORTANT NOTICE" });
    const result = validateQuote(quote, ctx({ text }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "quote_title" }));
  });

  it("catches the overfitted room-type example, 'Best room', via repetition on the page", () => {
    const text = Array(6).fill("(1) Best room choice according to your dates").join("\n");
    // room_type isn't one of the checked identity fields, but accommodation
    // sharing the same short repeated phrase demonstrates the same mechanism.
    const quote = baseQuote({ accommodation: "Best room" });
    const result = validateQuote(quote, ctx({ text }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "accommodation" }));
  });

  it("does not flag a normal, short, non-repeated identity field", () => {
    const quote = baseQuote({ accommodation: "Hotel Regente", ship_name: undefined });
    const result = validateQuote(quote, ctx({ text: "Hotel Regente is a lovely 4-star property." }));
    expect(result.issues.some((i) => i.code === "FIELD_LOOKS_LIKE_PROSE")).toBe(false);
  });
});

describe("validateQuote — capture completeness (wait.textMatches as a post-hoc gate)", () => {
  const spec = { version: 1, fields: {}, wait: { textMatches: "£\\s?[\\d,]{2,}" } } as ExtractionSpec;

  it("flags a capture whose text never matches the spec's own ready-signal", () => {
    const result = validateQuote(baseQuote({ sales_price: 0, price_per_person: 0 }), ctx({ text: "Loading your quote…", spec }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "CAPTURE_INCOMPLETE", level: "error" }));
  });

  it("does not flag a capture whose text does match the ready-signal", () => {
    const result = validateQuote(baseQuote(), ctx({ text: "Your total price: £2,000", spec }));
    expect(result.issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(false);
  });

  it("skips the check entirely when no page text is available (e.g. the automated /scrape path)", () => {
    const result = validateQuote(baseQuote(), ctx({ text: "", spec }));
    expect(result.issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(false);
  });
});

describe("validateQuote — stale ready-pattern is not an incomplete capture", () => {
  // The seeded TUI holiday pattern: it never matches a page that prints "£" and "pp" on separate lines.
  const spec = { version: 1, fields: {}, wait: { textMatches: "£\\d+[.,]?\\d*pp" } } as ExtractionSpec;
  // No price was extracted by the spec (zero quote): the page text alone decides stale vs incomplete.
  const codes = (text: string, over: Partial<ScrapedQuoteJson> = { sales_price: 0, price_per_person: 0 }) =>
    validateQuote(baseQuote(over), ctx({ text, spec })).issues;

  it("warns WAIT_PATTERN_STALE, with no error, when the pattern misses but a price is on the page", () => {
    const issues = codes("£\n1905.00\npp\nTotal price £3810.00\nIncl. mandatory fees & taxes");
    expect(issues).toContainEqual(expect.objectContaining({ code: "WAIT_PATTERN_STALE", level: "warn" }));
    expect(issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(false);
  });
  it("reads a thousands-comma amount and a GBP amount as a price", () => {
    expect(codes("Total £12,450 per party").some((i) => i.code === "WAIT_PATTERN_STALE")).toBe(true);
    expect(codes("Total 2400.00 GBP").some((i) => i.code === "WAIT_PATTERN_STALE")).toBe(true);
  });
  it("keeps CAPTURE_INCOMPLETE when no price is on the page", () => {
    expect(codes("Loading your quote…")).toContainEqual(expect.objectContaining({ code: "CAPTURE_INCOMPLETE", level: "error" }));
  });
  it("does not count small furniture such as '£5 off' as a price", () => {
    const issues = codes("Loading… £5 off your next booking, £10 deposit");
    expect(issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(true);
    expect(issues.some((i) => i.code === "WAIT_PATTERN_STALE")).toBe(false);
  });
  it("a half-loaded page showing only a from-price and a saving is still incomplete", () => {
    const issues = validateQuote(baseQuote({ sales_price: 0, price_per_person: 0 }), ctx({ text: "Loading your price...\nHolidays from £299pp\nSave up to £400", spec: { version: 1, fields: {}, wait: { textMatches: "Total price" } } as ExtractionSpec })).issues;
    expect(issues).toContainEqual(expect.objectContaining({ code: "CAPTURE_INCOMPLETE", level: "error" }));
    expect(issues.some((i) => i.code === "WAIT_PATTERN_STALE")).toBe(false);
  });
  it("a price the spec extracted makes a missed pattern stale, whatever the page text says", () => {
    const issues = codes("Loading…", { sales_price: 2000, price_per_person: 1000 });
    expect(issues).toContainEqual(expect.objectContaining({ code: "WAIT_PATTERN_STALE", level: "warn" }));
    expect(issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(false);
  });
  it("the TUI cruise page (price not extracted, \"Total price £3810.00\" printed) is stale, not incomplete", () => {
    const issues = codes("YOUR CRUISE\n£\n1905.00\npp\nTotal price £3810.00\nIncl. mandatory fees & taxes");
    expect(issues.some((i) => i.code === "WAIT_PATTERN_STALE")).toBe(true);
    expect(issues.some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(false);
  });
  it("a weak \"Price\" label alone does not make the page loaded", () => {
    expect(codes("Price\n£1,200").some((i) => i.code === "CAPTURE_INCOMPLETE")).toBe(true);
  });
  it("raises nothing when the pattern matches", () => {
    const issues = codes("Total £3810pp");
    expect(issues.some((i) => i.code === "CAPTURE_INCOMPLETE" || i.code === "WAIT_PATTERN_STALE")).toBe(false);
  });
});

describe("validateQuote — spec coverage", () => {
  it("warns when more than 40% of the spec's declared fields resolved empty", () => {
    const spec = {
      version: 1,
      fields: {
        sales_price: { from: "text", regex: "x" },
        board_basis: { from: "text", regex: "x" },
        room_type: { from: "text", regex: "x" },
        promotion_code: { from: "text", regex: "x" },
        star_rating: { from: "text", regex: "x" },
      },
    } as unknown as ExtractionSpec;
    // sales_price and price_per_person are non-empty (2000/1000), the other
    // three declared fields (board_basis is set on baseQuote, so make it empty
    // too) are blank — 3/5 = 60% empty.
    const quote = baseQuote({ board_basis: "", room_type: "", promotion_code: "", star_rating: "" });
    const result = validateQuote(quote, ctx({ spec }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "SPEC_COVERAGE_LOW", level: "warn" }));
  });

  it("does not warn when coverage is healthy", () => {
    const spec = {
      version: 1,
      fields: {
        sales_price: { from: "text", regex: "x" },
        board_basis: { from: "text", regex: "x" },
      },
    } as unknown as ExtractionSpec;
    const result = validateQuote(baseQuote(), ctx({ spec }));
    expect(result.issues.some((i) => i.code === "SPEC_COVERAGE_LOW")).toBe(false);
  });

  it("is a no-op when no spec is supplied", () => {
    const result = validateQuote(baseQuote({ sales_price: 0, board_basis: "", room_type: "" }), ctx());
    expect(result.issues.some((i) => i.code === "SPEC_COVERAGE_LOW")).toBe(false);
  });
});

describe("validateQuote — overall level and issue collection", () => {
  it("returns 'ok' with no issues for a clean quote", () => {
    const result = validateQuote(baseQuote(), ctx());
    expect(result).toEqual({ level: "ok", issues: [] });
  });

  it("collects every failing check instead of stopping at the first (Fellegi-Holt localisation)", () => {
    const quote = baseQuote({ sales_price: 0, travel_date: "not-a-date", ship_name: "Thrilling onboard activities" });
    const result = validateQuote(quote, ctx());
    const codes = result.issues.map((i) => i.code);
    expect(codes).toContain("PRICE_ZERO");
    expect(codes).toContain("DATE_NOT_ISO");
    expect(codes).toContain("FIELD_LOOKS_LIKE_PROSE");
    expect(result.level).toBe("error");
  });

  it("never throws, regardless of how malformed the input is", () => {
    const malformed = baseQuote({ travel_date: "", currency: "", itinerary: [] });
    expect(() => validateQuote(malformed, ctx())).not.toThrow();
  });
});

// ─── Prose heuristic: measured against real pipeline output ──────────────────
// The prose check earns its place only if it stays quiet on correct data. A
// word-count limit tight enough to catch a SHORT stock phrase ("Thrilling
// onboard activities", 3 words) flagged seven of the ten correct values this
// pipeline has actually produced — every real cruise title, and "Freedom of
// the Seas" — while still missing "IMPORTANT NOTICE" and "Best room". A
// warning that fires on most valid imports teaches agents to ignore the panel,
// which hides the real failures. These two lists are the measurement; keep
// both green when tuning.
describe("validateQuote — prose heuristic does not cry wolf", () => {
  const CORRECT: [keyof ScrapedQuoteJson, string][] = [
    ["ship_name", "Freedom of the Seas"],
    ["ship_name", "Queen Elizabeth"],
    ["ship_name", "Carnival Conquest"],
    ["ship_name", "VALIANT LADY"],
    ["cruise_title", "Southern Caribbean & Aruban Nights"],
    ["cruise_title", "7 Night Spain & Portugal Cruise"],
    ["quote_title", "3-Day The Bahamas from Miami, FL"],
    ["quote_title", "Spain and Eastern Caribbean"],
    ["accommodation", "Britannia Inside Staterooms"],
    ["accommodation", "Plaza Prague Hotel"],
  ];

  it.each(CORRECT)("leaves a real %s alone: %s", (field, value) => {
    const result = validateQuote(baseQuote({ [field]: value } as Partial<ScrapedQuoteJson>), ctx());
    expect(result.issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_PROSE")).toEqual([]);
  });

  const MIS_EXTRACTIONS: [keyof ScrapedQuoteJson, string][] = [
    // Royal Caribbean — the case-insensitive "Onboard" prose match.
    ["ship_name", "Thrilling onboard activities"],
    // Cunard — "On board ([A-Za-z ]+)" catching the accommodation blurb.
    ["ship_name", "our ships to make your voyage as comfortable as possible"],
    // Carnival — a positional headings rule silently reading the page body.
    ["quote_title", "IMPORTANT NOTICE"],
  ];

  it.each(MIS_EXTRACTIONS)("still catches %s = %s", (field, value) => {
    const result = validateQuote(baseQuote({ [field]: value } as Partial<ScrapedQuoteJson>), ctx());
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", level: "warn" }),
    );
  });
});

// A port list is not a day list. MSC prints "Santa Cruz De Tenerife | Puerto
// Del Rosario | Funchal (+ 3)" with no day against any port, so the rows carry
// sequence positions — and "(+ 3)" says the list is short by construction.
// Comparing nights to that row count is meaningless, and firing it alongside
// CRUISE_ITINERARY_PARTIAL would raise two warnings for one already-reported
// fact. A panel that cries wolf gets ignored, which is what the prose
// heuristic already taught us.
describe("validateQuote — a partial port list raises ONE warning, not two", () => {
  const MSC_TEXT = [
    "Your cruise", "Spain, Portugal",
    "Duration:", "7 nights",
    "Itinerary:", "Santa Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)",
  ].join("\n");

  const partialQuote = () =>
    baseQuote({
      cruise_line: "MSC Cruises",
      ship_name: "MSC Fantasia",
      no_of_nights: 7,
      itinerary: [
        { day: 1, description: "Santa Cruz De Tenerife" },
        { day: 2, description: "Puerto Del Rosario" },
        { day: 3, description: "Funchal" },
      ],
    } as Partial<ScrapedQuoteJson>);

  it("reports the itinerary as partial", () => {
    const codes = validateQuote(partialQuote(), ctx({ text: MSC_TEXT })).issues.map((i) => i.code);
    expect(codes).toContain("CRUISE_ITINERARY_PARTIAL");
  });

  it("does NOT also complain that nights disagree with the day count", () => {
    // 7 nights vs 3 rows would trip the cross-field check, but those rows are
    // ports, not days, and three more are known to be missing.
    const codes = validateQuote(partialQuote(), ctx({ text: MSC_TEXT })).issues.map((i) => i.code);
    expect(codes).not.toContain("NIGHTS_ITINERARY_MISMATCH");
  });

  it("still checks nights against a REAL day table", () => {
    // A genuine day/port itinerary carries no port-list line, so the
    // cross-field check applies exactly as before.
    const q = baseQuote({
      cruise_line: "Royal Caribbean",
      // 4 days on the table means 3 nights, so 5 is a genuine disagreement —
      // exactly what this check exists to surface.
      no_of_nights: 5,
      itinerary: [
        { day: 1, description: "Southampton, England" },
        { day: 2, description: "Cruising" },
        { day: 3, description: "Bilbao, Spain" },
        { day: 4, description: "Southampton, England" },
      ],
    } as Partial<ScrapedQuoteJson>);
    const codes = validateQuote(q, ctx({ text: "Day\tPort\n1\nSouthampton" })).issues.map((i) => i.code);
    expect(codes).toContain("NIGHTS_ITINERARY_MISMATCH");
  });
});

// Once an agent picks a price it is always correct: a picked sales_price is
// never second-guessed by reconciliation against price_per_person (which may be
// a generated rule reading the wrong number — Virgin Voyages' "Grand total"
// £2,013.10 vs a per-person rule that read the party total).
describe("validateQuote — a picked price is trusted, the unverified field takes the blame", () => {
  const spec = (picked: Array<"sales_price" | "price_per_person">) =>
    ({
      version: 1,
      fields: {
        sales_price: { from: "text", regex: "Grand total", ...(picked.includes("sales_price") ? { origin: "picked" } : {}) },
        price_per_person: { from: "text", regex: "pp", ...(picked.includes("price_per_person") ? { origin: "picked" } : {}) },
      },
    }) as unknown as ExtractionSpec;
  const priceIssues = (q: ScrapedQuoteJson, c: ValidationContext) =>
    validateQuote(q, c).issues.filter((i) => i.code === "PRICE_PARTY_MISMATCH" || i.code === "PRICE_BELOW_PER_PERSON");
  // Virgin Voyages: picked "Grand total" £2,013.10; the generated per-person rule read the party total £2,065.10.
  const virginVoyages = () => baseQuote({ sales_price: 2013.1, price_per_person: 2065.1, adults: 2 });

  it("Virgin Voyages: a picked total against a wrong generated per-person is kept; the blame lands on price_per_person", () => {
    const issues = priceIssues(virginVoyages(), ctx({ spec: spec(["sales_price"]) }));
    expect(issues.map((i) => i.code).sort()).toEqual(["PRICE_BELOW_PER_PERSON", "PRICE_PARTY_MISMATCH"]);
    expect(issues.every((i) => i.field === "price_per_person")).toBe(true);
    expect(issues.some((i) => i.field === "sales_price")).toBe(false);
  });

  it("a per-person figure recorded as the total, with the total picked, still raises (on price_per_person)", () => {
    const issues = priceIssues(baseQuote({ sales_price: 1200, price_per_person: 1200, adults: 2 }), ctx({ spec: spec(["sales_price"]) }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "PRICE_PARTY_MISMATCH", field: "price_per_person" });
  });

  it("raises nothing when both are picked", () => {
    expect(priceIssues(virginVoyages(), ctx({ spec: spec(["sales_price", "price_per_person"]) }))).toEqual([]);
  });

  it("blames sales_price when only price_per_person is picked", () => {
    const issues = priceIssues(virginVoyages(), ctx({ spec: spec(["price_per_person"]) }));
    expect(issues.map((i) => i.code).sort()).toEqual(["PRICE_BELOW_PER_PERSON", "PRICE_PARTY_MISMATCH"]);
    expect(issues.every((i) => i.field === "sales_price")).toBe(true);
  });

  it("blames sales_price when neither is picked (Cunard bug on a Carnival / Jet2 style spec)", () => {
    const issues = priceIssues(baseQuote({ sales_price: 1200, price_per_person: 1200, adults: 2 }), ctx());
    expect(issues.map((i) => i.code)).toEqual(["PRICE_PARTY_MISMATCH"]);
    expect(issues[0].field).toBe("sales_price");
  });

  it("counts adults + children as travellers (2 adults + 2 children at 500pp = 2000)", () => {
    expect(priceIssues(baseQuote({ sales_price: 2000, price_per_person: 500, adults: 2, children: 2 }), ctx())).toEqual([]);
  });

  it("accepts a free-child-place deal: total = adults x pp (2A + 1C, 1000 = 2 x 500)", () => {
    expect(priceIssues(baseQuote({ sales_price: 1000, price_per_person: 500, adults: 2, children: 1 }), ctx())).toEqual([]);
  });

  it("accepts an averaged per-person price: total = party x pp (2A + 1C, 1500 = 3 x 500)", () => {
    expect(priceIssues(baseQuote({ sales_price: 1500, price_per_person: 500, adults: 2, children: 1 }), ctx())).toEqual([]);
  });

  it("excludes infants from travellers", () => {
    expect(priceIssues(baseQuote({ sales_price: 1500, price_per_person: 500, adults: 2, children: 1, infants: 1 }), ctx())).toEqual([]);
  });

  it("still flags a per-person total for a family, and the message names both reconciliations", () => {
    const issue = priceIssues(baseQuote({ sales_price: 500, price_per_person: 500, adults: 2, children: 2 }), ctx()).find((i) => i.code === "PRICE_PARTY_MISMATCH");
    expect(issue?.message).toContain("price_per_person × adults");
    expect(issue?.message).toContain("all travellers (adults + children)");
  });

  it("keeps PRICE_ZERO even when sales_price is picked", () => {
    const issues = validateQuote(baseQuote({ sales_price: 0 }), ctx({ spec: spec(["sales_price"]) })).issues;
    expect(issues.some((i) => i.code === "PRICE_ZERO")).toBe(true);
  });
});

describe('validateQuote — PICKED_FIELD_MISSED', () => {
  it('warns (never errors) for a picked field that resolved empty, naming the field and pick date', () => {
    const spec: ExtractionSpec = {
      version: 1,
      fields: { ship_name: { from: 'text', regex: 'x([^\n]+)', origin: 'picked', pickedAt: '2026-10-01T10:00:00.000Z' } },
    };
    const res = validateQuote({ ship_name: '' } as unknown as ScrapedQuoteJson, { url: 'https://a.com', text: '', spec });
    const issue = res.issues.find((i) => i.code === 'PICKED_FIELD_MISSED');
    expect(issue?.level).toBe('warn');
    expect(issue?.field).toBe('ship_name');
    expect(issue?.message).toContain('2026-10-01');
  });
});

describe('validateQuote — missing flights section', () => {
  const spec: ExtractionSpec = {
    version: 1,
    fields: {},
    flightsSection: { startLabel: 'Your flights', origin: 'picked', pickedAt: '2026-10-01T10:00:00.000Z' },
  };
  const quote = { flights: [] } as unknown as ScrapedQuoteJson;

  it('warns when the picked section was not found on this page', () => {
    const res = validateQuote(quote, { url: 'https://a.com', text: '', spec, flightsSectionFound: false });
    const issue = res.issues.find((i) => i.field === 'flights_section');
    expect(issue?.code).toBe('PICKED_FIELD_MISSED');
    expect(issue?.level).toBe('warn');
    expect(issue?.message).toBe("The flights section you picked on 2026-10-01 wasn't found on this page — re-pick it with the field picker.");
  });

  it('stays quiet when the section was found or the check did not run', () => {
    const found = validateQuote(quote, { url: 'https://a.com', text: '', spec, flightsSectionFound: true });
    const unchecked = validateQuote(quote, { url: 'https://a.com', text: '', spec });
    expect(found.issues.some((i) => i.field === 'flights_section')).toBe(false);
    expect(unchecked.issues.some((i) => i.field === 'flights_section')).toBe(false);
  });
});

// A real name is printed all over its own page (title, breadcrumbs, flight rows), so repetition must not
// make a proper noun look like a stock phrase. Counts below mirror the live Jet2 / easyJet / TUI captures.
describe("validateQuote — repeated proper nouns are not prose", () => {
  const repeated = (name: string, times: number) => Array(times).fill(`${name} - details`).join("\n");
  const flight = (from: string, to: string) => ({
    flight_number: "X1", flight_type: "outbound" as const, departing_airport: "AAA", departing_airport_name: from,
    departure_date_time: "2026-12-27T10:00", arrival_airport: "BBB", arrival_airport_name: to, arrival_date_time: "2026-12-27T13:00",
  });

  it.each([
    ["accommodation", "Valmar Corfu by Louis Hotels"],
    ["quote_title", "Valmar Corfu by Louis Hotels"],
  ] as [keyof ScrapedQuoteJson, string][])("leaves %s = %s alone when the page prints it many times", (field, value) => {
    const result = validateQuote(baseQuote({ [field]: value } as Partial<ScrapedQuoteJson>), ctx({ text: repeated(value, 6) }));
    expect(result.issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_PROSE")).toEqual([]);
  });

  it.each(["Corfu", "London Luton", "Amsterdam", "Newcastle", "Tenerife South"])("leaves the airport name %s alone when repeated", (name) => {
    const quote = baseQuote({ flights: [flight(name, name)] });
    const result = validateQuote(quote, ctx({ text: repeated(name, 20) }));
    expect(result.issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_PROSE")).toEqual([]);
  });

  it("still flags a repeated SHOUTED phrase and a repeated lower-case fragment", () => {
    expect(validateQuote(baseQuote({ quote_title: "IMPORTANT NOTICE" }), ctx({ text: repeated("IMPORTANT NOTICE", 5) })).issues).toContainEqual(
      expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "quote_title" }),
    );
    expect(validateQuote(baseQuote({ accommodation: "to your hotel" }), ctx({ text: repeated("to your hotel", 5) })).issues).toContainEqual(
      expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "accommodation" }),
    );
  });
});

describe("validateQuote — a code is not a name (FIELD_LOOKS_LIKE_CODE)", () => {
  const URL_WITH_CODE = "https://x.test/cruise?shipCode=150013&to[]=L34386:CruiseArea&area=Canaries";
  const codes = (over: Partial<ScrapedQuoteJson>, text = "Marella Discovery 2 sails from Tenerife") =>
    validateQuote(baseQuote(over), ctx({ url: URL_WITH_CODE, text })).issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_CODE");

  it("flags an all-digit ship name (the shipCode URL param)", () => {
    expect(codes({ ship_name: "150013" })).toContainEqual(expect.objectContaining({ field: "ship_name", level: "warn" }));
  });
  it.each(["ZO03", "L34386", "12", "5*"])("flags the id-like value %s", (value) => {
    expect(codes({ resort: value }).map((i) => i.field)).toEqual(["resort"]);
  });
  it("flags a value equal to a URL parameter value the page never prints", () => {
    expect(codes({ destination: "Canaries" }, "nothing about it").map((i) => i.field)).toEqual(["destination"]);
  });
  it("does not flag that URL value when the page prints it", () => {
    expect(codes({ destination: "Canaries" }, "Explore the Canaries")).toEqual([]);
  });
  it.each(["Marella Discovery 2", "Hotel 4 You", "H10 Costa Adeje Palace", "Riu Palace 5*", "Hotel Regente"])("leaves the real name %s alone", (value) => {
    expect(codes({ accommodation: value })).toEqual([]);
  });
});

describe("validateQuote — a cruise port is not an airport (CRUISE_PORT_IS_AIRPORT)", () => {
  const flights = [
    { flight_number: "A1", flight_type: "outbound" as const, departing_airport: "NCL", departing_airport_name: "Newcastle", departure_date_time: "2027-01-01T14:45", arrival_airport: "TFS", arrival_airport_name: "Tenerife South", arrival_date_time: "2027-01-01T19:30" },
  ];
  const run = (over: Partial<ScrapedQuoteJson>) =>
    validateQuote(baseQuote({ cruise_line: "Marella", ship_name: "Discovery 2", flights, ...over }), ctx()).issues.filter((i) => i.code === "CRUISE_PORT_IS_AIRPORT");

  it("flags a bare IATA code from the flights, case-insensitively, and leaves a shared airport NAME alone", () => {
    expect(run({ embarkation: "tfs", debarkation: "NCL" }).map((i) => i.field)).toEqual(["embarkation", "debarkation"]);
    expect(run({ embarkation: "Tenerife South", debarkation: "Newcastle" })).toEqual([]);
  });
  it("does not flag a real port", () => {
    expect(run({ embarkation: "Santa Cruz de Tenerife, Tenerife", debarkation: "Funchal" })).toEqual([]);
  });
  it("ignores a non-cruise quote", () => {
    expect(validateQuote(baseQuote({ flights, embarkation: "Newcastle" }), ctx()).issues.some((i) => i.code === "CRUISE_PORT_IS_AIRPORT")).toBe(false);
  });
});

// ─── Title-Case boilerplate is prose again; real names keep the repetition exemption ───
describe("validateQuote — repeated Title-Case boilerplate is prose", () => {
  const BOILERPLATE = [
    "Free Cancellation", "Price Match Guarantee", "All Inclusive", "Your Holiday Summary", "Terms And Conditions",
    "Book Now", "Low Deposit", "ATOL Protected", "Customer Reviews", "Check Availability", "Room Only", "Half Board",
    "Manage My Booking", "Cookie Settings", "Read More",
  ];
  const repeated = (v: string) => Array(10).fill(v).join("\n");
  it.each(BOILERPLATE)("flags %s repeated 10 times", (value) => {
    const result = validateQuote(baseQuote({ accommodation: value }), ctx({ text: repeated(value) }));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_PROSE", field: "accommodation" }));
  });
  it.each(["Valmar Corfu by Louis Hotels", "London Luton", "Corfu", "Amsterdam", "Tenerife South", "New W Hotel", "Marella Discovery 2"])(
    "keeps the exemption for the real name %s repeated 10 times",
    (value) => {
      const result = validateQuote(baseQuote({ accommodation: value }), ctx({ text: repeated(value) }));
      expect(result.issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_PROSE")).toEqual([]);
    },
  );
  it("exports one stop-lexicon constant", () => {
    expect(UI_STOP_WORDS.has("cancellation")).toBe(true);
    expect(UI_STOP_WORDS.has("corfu")).toBe(false);
  });
});

describe("validateQuote — cabin / room codes and unrendered template text", () => {
  const issuesFor = (over: Partial<ScrapedQuoteJson>) =>
    validateQuote(baseQuote(over), ctx({ text: "Page text" })).issues.filter((i) => i.code === "FIELD_LOOKS_LIKE_CODE");
  it.each(["1A", "B2", "12"])("does not flag the cabin / room category %s by shape", (v) => {
    expect(issuesFor({ cabin_type: v, room_type: v })).toEqual([]);
  });
  it("still flags the SHAPE of a code in a name field such as accommodation", () => {
    expect(issuesFor({ accommodation: "B2" }).map((i) => i.field)).toEqual(["accommodation"]);
  });
  it("flags a cabin_type URL parameter value the page never prints", () => {
    const r = validateQuote(baseQuote({ cabin_type: "xk92" }), ctx({ url: "https://x.test/?c=xk92", text: "Page text" }));
    expect(r.issues).toContainEqual(expect.objectContaining({ code: "FIELD_LOOKS_LIKE_CODE", field: "cabin_type" }));
  });
  it.each(["outside cabin UA_only 2 UA_typeLeft (other", "Hotel {{name}}", "Hotel ${name}", "Room %s", "[object Object]", "undefined", "null", "NaN"])(
    "flags unrendered template text: %s",
    (v) => {
      const found = issuesFor({ accommodation: v, cabin_type: v });
      expect(found.map((i) => i.field)).toEqual(["accommodation", "cabin_type"]);
      expect(found[0].message).toContain("unrendered template text");
    },
  );
  it("does not mistake a normal underscore-free name for a template", () => {
    expect(issuesFor({ accommodation: "Nullarbor Hotel", cabin_type: "Outside Cabin" })).toEqual([]);
  });
});

describe("validateQuote — NIGHTS_DERIVED_FROM_FLIGHTS", () => {
  it("warns on no_of_nights only when the interpreter says it derived them", () => {
    const warn = validateQuote(baseQuote({ no_of_nights: 4 }), ctx({ nightsDerivedFromFlights: true })).issues;
    expect(warn).toContainEqual(expect.objectContaining({ code: "NIGHTS_DERIVED_FROM_FLIGHTS", level: "warn", field: "no_of_nights" }));
    expect(validateQuote(baseQuote({ no_of_nights: 4 }), ctx()).issues.some((i) => i.code === "NIGHTS_DERIVED_FROM_FLIGHTS")).toBe(false);
  });
});
