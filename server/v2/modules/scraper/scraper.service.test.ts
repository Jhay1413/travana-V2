import { beforeEach, describe, expect, it, vi } from "vitest";

const { extractFields, checkAiAllowed } = vi.hoisted(() => ({ extractFields: vi.fn(), checkAiAllowed: vi.fn() }));
const { validateControl } = vi.hoisted(() => ({ validateControl: { calls: 0, throwOnCall: 0 } }));
vi.mock("./extraction/extraction.validate", async (importOriginal) => {
  const real = await importOriginal<typeof import("./extraction/extraction.validate")>();
  return {
    ...real,
    validateQuote: (...args: Parameters<typeof real.validateQuote>) => {
      validateControl.calls++;
      if (validateControl.throwOnCall && validateControl.calls === validateControl.throwOnCall) throw new Error("validate boom");
      return real.validateQuote(...args);
    },
  };
});
vi.mock("./extraction/extraction-fallback-ai.service", () => ({ extractionFallbackAiService: { extractFields } }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage: vi.fn() } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { scraperService, supplierIdentityFromUrl } from "./scraper.service";
import type { ExtractionSpec } from "./extraction/extraction.types";
import { itineraryExtractionAiService } from "./extraction/itinerary-extraction-ai.service";

// Every supplier auto-created from a captured page takes its identity from here,
// so a wrong split means a badly-named supplier and — worse — a deepLink that
// matches the wrong sites.
describe("supplierIdentityFromUrl", () => {
  it("names a supplier after the registrable domain's main label", () => {
    expect(supplierIdentityFromUrl("https://example.com/deal/123")).toEqual({
      key: "example",
      name: "Example",
      hostIncludes: "example.com",
    });
  });

  it("ignores www and portal subdomains", () => {
    expect(supplierIdentityFromUrl("https://www.easyjet.com/en/holidays/x?y=1").key).toBe("easyjet");
    expect(supplierIdentityFromUrl("https://trade.jet2holidays.com/beach/spain/x").key).toBe("jet2holidays");
    expect(supplierIdentityFromUrl("https://booking.tui.co.uk/x").key).toBe("tui");
  });

  it("handles compound public suffixes", () => {
    expect(supplierIdentityFromUrl("https://www.hoseasons.co.uk/agents/x")).toEqual({
      key: "hoseasons",
      name: "Hoseasons",
      hostIncludes: "hoseasons.co.uk",
    });
    expect(supplierIdentityFromUrl("https://www.travelrepublic.com.au/x").hostIncludes).toBe("travelrepublic.com.au");
  });

  it("matches the whole portal, not just the captured subdomain", () => {
    // hostIncludes is a substring test on the hostname, so a deal captured from
    // trade.* must still resolve when a later one comes from www.*.
    const { hostIncludes } = supplierIdentityFromUrl("https://trade.jet2holidays.com/x");
    expect("www.jet2holidays.com".includes(hostIncludes)).toBe(true);
    expect("trade.jet2holidays.com".includes(hostIncludes)).toBe(true);
    expect("jet2holidays.com.evil.test".includes(hostIncludes)).toBe(true); // known: substring match
  });

  it("keeps hyphenated names and rejects an unusable URL", () => {
    expect(supplierIdentityFromUrl("https://deals.some-operator.net/a").key).toBe("some-operator");
    expect(() => supplierIdentityFromUrl("not a url")).toThrow();
  });
});

// ─── AI field fallback inside importFromPage ─────────────────────────────────
// Real interpreter + validator + slice + verifier; only the model call, the
// usage gate and the flight refiners are mocked.
const PAGE_TEXT = [
  "Hotel Sol Playa",
  "Your holiday",
  "Total price £1,200.00",
  "Per person £5,000.00",
  "7 nights Half Board",
  "Departing 12 May 2028",
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
].join("\n");

const baseSpec = (over: Record<string, unknown> = {}): ExtractionSpec =>
  ({
    version: 1,
    fields: {
      accommodation: { from: "text", group: 1, regex: "(Hotel Sol Playa)" },
      no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
      travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
      sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
      ...over,
    },
  }) as ExtractionSpec;

const importWith = async (spec: ExtractionSpec, text = PAGE_TEXT) => {
  vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
    supplierKey: "acme",
    supplierName: "Acme",
    config: { extraction: spec, captureOnly: true, deepLink: { hostIncludes: "acme.test", pathIncludes: "" } },
    credentials: {},
  } as never);
  return scraperService.importFromPage(
    { url: "https://www.acme.test/deal/1", title: "Acme deal", text, supplierKey: "acme" },
    { orgId: "org-1" } as never,
  );
};

describe("importFromPage AI field fallback", () => {
  beforeEach(() => {
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("makes no AI call and reports nothing when validation is clean", async () => {
    const result = await importWith(baseSpec());
    expect(result.validation.issues.map((i) => i.code)).not.toContain("PRICE_ZERO");
    expect(result.quote.sales_price).toBe(1200);
    expect(result.aiFilled).toEqual([]);
    expect(checkAiAllowed).not.toHaveBeenCalled();
    expect(extractFields).not.toHaveBeenCalled();
  });

  it("fills a failed price from verified AI output and lists it", async () => {
    extractFields.mockResolvedValue({ sales_price: { value: 1200, evidence: "Total price £1,200.00" } });
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(extractFields.mock.calls[0][1].fields).toEqual(["sales_price", "price_per_person"]); // both are 0
    expect(result.quote.sales_price).toBe(1200);
    expect(result.aiFilled).toEqual(["sales_price"]);
    expect(result.validation.issues.map((i) => i.code)).not.toContain("PRICE_ZERO");
  });

  it("drops a value the page does not back", async () => {
    extractFields.mockResolvedValue({ sales_price: { value: 9999, evidence: "Total price £9,999.00" } });
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(result.quote.sales_price).toBe(0);
    expect(result.aiFilled).toEqual([]);
    expect(result.validation.issues.map((i) => i.code)).toContain("PRICE_ZERO");
  });

  it("takes back AI values that cause a NEW validation error", async () => {
    // AI total £1,200 + AI per-person £5,000 => the total is below one person's share
    extractFields.mockResolvedValue({
      sales_price: { value: 1200, evidence: "Total price £1,200.00" },
      price_per_person: { value: 5000, evidence: "Per person £5,000.00" },
    });
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(result.quote.sales_price).toBe(0);
    expect(result.quote.price_per_person).toBe(0);
    expect(result.aiFilled).toEqual([]);
    const codes = result.validation.issues.map((i) => i.code);
    expect(codes).not.toContain("PRICE_BELOW_PER_PERSON");
    expect(codes).toContain("PRICE_ZERO"); // the original problem is still reported
  });

  it("is skipped when the org's AI allowance says no", async () => {
    checkAiAllowed.mockResolvedValue({ allowed: false, remaining: 0, warnThresholdCrossed: true });
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(checkAiAllowed).toHaveBeenCalledWith("org-1");
    expect(extractFields).not.toHaveBeenCalled();
    expect(result.aiFilled).toEqual([]);
    expect(result.quote.sales_price).toBe(0);
  });

  it("fails OPEN when the allowance check itself throws", async () => {
    checkAiAllowed.mockRejectedValue(new Error("db down"));
    extractFields.mockResolvedValue({ sales_price: { value: 1200, evidence: "Total price £1,200.00" } });
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(result.aiFilled).toEqual(["sales_price"]);
  });

  it("never lets an AI failure break the import", async () => {
    extractFields.mockRejectedValue(new Error("boom"));
    const result = await importWith(baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }));
    expect(result.aiFilled).toEqual([]);
    expect(result.quote.sales_price).toBe(0);
  });

  it("makes no AI call for a lodge", async () => {
    await importWith({ ...baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } }), packageType: "lodge" });
    expect(extractFields).not.toHaveBeenCalled();
  });
});

describe("importFromPage AI field fallback: review regressions", () => {
  beforeEach(() => {
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    validateControl.calls = 0;
    validateControl.throwOnCall = 0;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  const brokenPrice = () => baseSpec({ sales_price: { from: "text", group: 1, regex: "NOPE ([\\d,.]+)", transform: "number" } });

  it("a throw after values were written restores the exact regex result", async () => {
    extractFields.mockResolvedValue({ sales_price: { value: 1200, evidence: "Total price £1,200.00" } });
    validateControl.throwOnCall = 2; // the re-validation after the AI value was applied
    const result = await importWith(brokenPrice());
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(result.quote.sales_price).toBe(0);
    expect(result.aiFilled).toEqual([]);
    expect(result.validation.issues.map((i) => i.code)).toContain("PRICE_ZERO");
    // nothing the AI wrote is left behind
    expect(result.quote.check_in_date_time).toBe(result.quote.travel_date);
  });

  it("logs a fixed reason, never the error text, when the fallback fails", async () => {
    extractFields.mockResolvedValue({ sales_price: { value: 1200, evidence: "Total price £1,200.00" } });
    validateControl.throwOnCall = 2;
    await importWith(brokenPrice());
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls);
    expect(logged).not.toContain("validate boom");
    expect(logged).toContain("Error");
  });

  const CRUISE_LINES = [
    "Cunard Queen Mary 2",
    "Itinerary",
    "Southampton",
    "Hamburg",
    "At sea",
    "Oslo",
    "Total price £3,000.00",
    "NIGHTS_LINE",
    "Departing 12 May 2028",
    "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  ];
  const cruiseSpec = (withNights: boolean) =>
    ({
      version: 1,
      packageType: "cruise",
      fields: {
        cruise_line: { from: "text", group: 1, regex: "(Cunard)" },
        ship_name: { from: "text", group: 1, regex: "Cunard (Queen Mary 2)" },
        travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
        sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
        // Two rules that never match push coverage low so the empty fields get planned.
        cabin_type: { from: "text", group: 1, regex: "NOPE (cabin)" },
        embarkation: { from: "text", group: 1, regex: "NOPE (port)" },
        debarkation: { from: "text", group: 1, regex: "NOPE (end)" },
        ...(withNights ? { no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" } } : {}),
      },
    }) as ExtractionSpec;
  // 4 days => 3 nights.
  const fourDays = [1, 2, 3, 4].map((day, i) => ({ day, port: ["Southampton", "Hamburg", "", "Oslo"][i], arrive: "", depart: "", at_sea: i === 2 }));

  it("an AI itinerary that disagrees with the page's own nights is applied, then taken back with its issue", async () => {
    const extractDays = vi.spyOn(itineraryExtractionAiService, "extractItineraryFromSection").mockResolvedValue(fourDays);
    const applied = vi.spyOn(itineraryExtractionAiService, "applyVerifiedItinerary");
    const text = CRUISE_LINES.join("\n").replace("NIGHTS_LINE", "7 nights Fjords");

    const result = await importWith(cruiseSpec(true), text);

    expect(extractDays).toHaveBeenCalledTimes(1);
    // The AI days passed verifyAiItinerary and WERE applied (the helper returned true) ...
    expect(applied).toHaveBeenCalledTimes(1);
    expect(applied.mock.results[0].value).toBe(true);
    // ... and then reverted: no itinerary, the regex-origin nights intact, no mismatch left.
    expect(result.quote.itinerary ?? []).toEqual([]);
    expect(result.quote.no_of_nights).toBe(7);
    expect(result.aiFilled).not.toContain("itinerary");
    expect(result.aiFilled).not.toContain("no_of_nights");
    expect(result.validation.issues.map((i) => i.code)).not.toContain("NIGHTS_ITINERARY_MISMATCH");
  });

  it("AI nights that agree with the AI itinerary are both kept and both reported", async () => {
    vi.spyOn(itineraryExtractionAiService, "extractItineraryFromSection").mockResolvedValue(fourDays);
    const applied = vi.spyOn(itineraryExtractionAiService, "applyVerifiedItinerary");
    extractFields.mockResolvedValue({ no_of_nights: { value: 3, evidence: "3 nights" } });
    const text = CRUISE_LINES.join("\n").replace("NIGHTS_LINE", "3 nights Fjords");

    const result = await importWith(cruiseSpec(false), text);

    expect(extractFields.mock.calls[0][1].fields).toContain("no_of_nights");
    expect(applied.mock.results[0].value).toBe(true);
    expect(result.quote.no_of_nights).toBe(3);
    expect(result.quote.itinerary?.map((d) => d.description)).toEqual(["Southampton", "Hamburg", "At sea", "Oslo"]);
    expect(result.aiFilled).toEqual(expect.arrayContaining(["no_of_nights", "itinerary"]));
    expect(result.validation.issues.map((i) => i.code)).not.toContain("NIGHTS_ITINERARY_MISMATCH");
  });
});

describe("importFromPage AI field fallback: title / nights conflict", () => {
  beforeEach(() => {
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    validateControl.calls = 0;
    validateControl.throwOnCall = 0;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(itineraryExtractionAiService, "extractItineraryFromSection").mockResolvedValue([]);
  });

  it("an AI cruise_title whose nights contradict the page (NIGHTS_SOURCE_CONFLICT) is taken back first", async () => {
    const text = [
      "Cunard Queen Mary 2",
      "Total price £3,000.00",
      "7 nights Fjords",
      "Departing 12 May 2028",
      "Ship: 28-night Fjords Cruise",
      "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
    ].join("\n");
    const spec = {
      version: 1,
      packageType: "cruise",
      fields: {
        cruise_line: { from: "text", group: 1, regex: "(Cunard)" },
        ship_name: { from: "text", group: 1, regex: "Cunard (Queen Mary 2)" },
        no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
        travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
        sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
        cruise_title: { from: "text", group: 1, regex: "NOPE (title)" },
        cabin_type: { from: "text", group: 1, regex: "NOPE (cabin)" },
        embarkation: { from: "text", group: 1, regex: "NOPE (port)" },
        debarkation: { from: "text", group: 1, regex: "NOPE (end)" },
      },
    } as ExtractionSpec;
    extractFields.mockResolvedValue({ cruise_title: { value: "28-night Fjords Cruise", evidence: "28-night Fjords Cruise" } });

    const result = await importWith(spec, text);

    expect(extractFields.mock.calls[0][1].fields).toContain("cruise_title");
    expect(result.quote.cruise_title ?? "").toBe("");
    expect(result.aiFilled).not.toContain("cruise_title");
    expect(result.validation.issues.map((i) => i.code)).not.toContain("NIGHTS_SOURCE_CONFLICT");
  });
});
