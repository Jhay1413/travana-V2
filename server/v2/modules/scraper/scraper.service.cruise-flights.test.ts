import { beforeEach, describe, expect, it, vi } from "vitest";

const { extractFields, checkAiAllowed } = vi.hoisted(() => ({ extractFields: vi.fn(), checkAiAllowed: vi.fn() }));
const { refineQuoteFlights } = vi.hoisted(() => ({ refineQuoteFlights: vi.fn() }));
vi.mock("./extraction/extraction-fallback-ai.service", () => ({ extractionFallbackAiService: { extractFields } }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage: vi.fn() } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights, refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { CRUISE_ON_HOLIDAY_NOTE, scraperService } from "./scraper.service";
import type { ExtractionSpec } from "./extraction/extraction.types";
import {
  TUI_CRUISE_EXPECTED_LEGS,
  TUI_CRUISE_FLIGHTS_DEEP,
  TUI_CRUISE_FLIGHTS_TEXT,
  TUI_CRUISE_ONLY_TEXT,
  TUI_CRUISE_PAGE_HEAD,
} from "./extraction/tui-cruise-flights.fixture";
import { TUI_CRUISE_DEEP, TUI_CRUISE_HEADINGS, TUI_CRUISE_TITLE, TUI_CRUISE_URL, TUI_CRUISE_VISIBLE } from "./extraction/tui-cruise-capture.fixture";

// The "Import Deal won't get the flights from the cruise" bug, through the real
// importFromPage pipeline (interpreter + validator + AI-fallback plan). Only the
// model calls, the usage gate and the supplier lookup are mocked.
const CRUISE_SPEC = { version: 1, packageType: "cruise", constants: { tour_operator: "TUI" }, fields: {} } as ExtractionSpec;
const URL = "https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours?noOfAdults=2&when=01-01-2027&sailingDate=01Jan27";

const importCruise = async (text: string, flightsText?: string) => {
  vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
    supplierKey: "tui-cruise",
    supplierName: "TUI Cruises (Marella)",
    config: { extraction: CRUISE_SPEC, captureOnly: true, deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "/cruise/" } },
    credentials: {},
  } as never);
  return scraperService.importFromPage(
    { url: URL, title: "Marella Cruises | New Name, Same Friendly Welcome", text, flightsText, supplierKey: "tui-cruise" },
    { orgId: "org-1" } as never,
  );
};
const compact = (flights: { flight_type: string; departing_airport: string; arrival_airport: string; departure_date_time: string; arrival_date_time: string }[]) =>
  flights.map((f) => `${f.flight_type} ${f.departing_airport}->${f.arrival_airport} ${f.departure_date_time}/${f.arrival_date_time}`);

describe("importFromPage: fly-cruise flights", () => {
  beforeEach(() => {
    extractFields.mockReset();
    extractFields.mockResolvedValue({});
    refineQuoteFlights.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("returns both legs for a cruise spec without any flight section or AI", async () => {
    const result = await importCruise(`${TUI_CRUISE_PAGE_HEAD}\n${TUI_CRUISE_FLIGHTS_TEXT}`, TUI_CRUISE_FLIGHTS_DEEP);
    expect(compact(result.quote.flights)).toEqual(TUI_CRUISE_EXPECTED_LEGS);
    expect(result.quote.cruise_line).toBe("TUI");
    expect(refineQuoteFlights).toHaveBeenCalledTimes(1); // runs, but with no section it never replaces the parser result
  });

  it("keeps the flights when the AI field fallback runs for the price", async () => {
    extractFields.mockResolvedValue({ sales_price: { value: 3810, evidence: "Total price £3810.00" } });
    const result = await importCruise(`${TUI_CRUISE_PAGE_HEAD}\n${TUI_CRUISE_FLIGHTS_TEXT}`);
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(extractFields.mock.calls[0][1].fields).not.toContain("flights");
    expect(result.quote.sales_price).toBe(3810);
    expect(compact(result.quote.flights)).toEqual(TUI_CRUISE_EXPECTED_LEGS);
  });

  it("a cruise-only page has no flights and no flight validation issue", async () => {
    const result = await importCruise(TUI_CRUISE_ONLY_TEXT);
    expect(result.quote.flights).toEqual([]);
    expect(result.validation.issues.filter((i) => /FLIGHT/i.test(i.code) || /^flights\[/.test(i.field ?? ""))).toEqual([]);
  });
});

// The cruise line / ship fall back to the operator, so the AI may read the real ones.
describe("importFromPage: cruise line and ship from the page", () => {
  const run = async () => {
    vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
      supplierKey: "tui-cruise",
      supplierName: "TUI Cruises (Marella)",
      config: { extraction: CRUISE_SPEC, captureOnly: true, deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "/cruise/" } },
      credentials: {},
    } as never);
    return scraperService.importFromPage(
      { url: TUI_CRUISE_URL, title: TUI_CRUISE_TITLE, text: TUI_CRUISE_VISIBLE, deepText: TUI_CRUISE_DEEP, headings: TUI_CRUISE_HEADINGS, supplierKey: "tui-cruise" },
      { orgId: "org-1" } as never,
    );
  };
  beforeEach(() => {
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("reports verified AI line and ship in aiFilled and puts them on the quote", async () => {
    extractFields.mockResolvedValue({
      cruise_line: { value: "Marella Cruises", evidence: "Marella Cruises" },
      ship_name: { value: "Marella Discovery 2", evidence: "Marella Discovery 2" },
    });
    const result = await run();
    expect(result.quote.cruise_line).toBe("Marella Cruises");
    expect(result.quote.ship_name).toBe("Marella Discovery 2");
    expect(result.aiFilled).toEqual(expect.arrayContaining(["cruise_line", "ship_name"]));
  });

  it("keeps the operator as the line, and never reports it as AI-filled, when nothing verifies", async () => {
    extractFields.mockResolvedValue({ cruise_line: { value: "Made Up Line", evidence: "Made Up Line" } });
    const result = await run();
    expect(result.quote.cruise_line).toBe("TUI");
    expect(result.quote.ship_name).toBe("");
    expect(result.aiFilled).not.toContain("cruise_line");
  });
});

// A /cruise/ URL read by a spec declared package-holiday (the tui-cruise row is not in the database yet).
describe("importFromPage: cruise page on a holiday spec", () => {
  const HOLIDAY_SPEC = { version: 1, packageType: "package-holiday", constants: { tour_operator: "TUI" }, fields: {} } as ExtractionSpec;
  const run = async (url: string) => {
    vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
      supplierKey: "tui",
      supplierName: "Tui",
      config: { extraction: HOLIDAY_SPEC, captureOnly: true, deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "" } },
      credentials: {},
    } as never);
    return scraperService.importFromPage({ url, title: "Deal", text: TUI_CRUISE_VISIBLE, supplierKey: "tui" }, { orgId: "org-1" } as never);
  };
  beforeEach(() => {
    extractFields.mockReset();
    extractFields.mockResolvedValue({});
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("adds a non-blocking CRUISE_PAGE_ON_HOLIDAY_SPEC warning", async () => {
    const result = await run(TUI_CRUISE_URL);
    expect(result.validation.issues).toContainEqual(expect.objectContaining({ code: "CRUISE_PAGE_ON_HOLIDAY_SPEC", level: "warn" }));
    // The explanatory sentence is the service's: the controller only joins it onto the message.
    expect(result.notes).toEqual([CRUISE_ON_HOLIDAY_NOTE]);
  });

  it("adds nothing for a holiday URL on the same spec", async () => {
    const result = await run("https://retailagents.tui.co.uk/retail/holiday/deal?when=01-01-2027");
    expect(result.validation.issues.map((i) => i.code)).not.toContain("CRUISE_PAGE_ON_HOLIDAY_SPEC");
    expect(result.notes).toEqual([]);
  });
});
