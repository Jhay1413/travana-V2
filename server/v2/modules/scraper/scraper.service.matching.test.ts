import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { extractFields, checkAiAllowed } = vi.hoisted(() => ({ extractFields: vi.fn(), checkAiAllowed: vi.fn() }));
vi.mock("./extraction/extraction-fallback-ai.service", () => ({ extractionFallbackAiService: { extractFields } }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage: vi.fn() } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { scraperService } from "./scraper.service";
import { scraperRepository } from "./scraper.repository";
import { extractionAiService } from "./extraction/extraction-ai.service";
import type { ExtractionSpec } from "./extraction/extraction.types";
import type { ScraperConfig } from "./scraper-engine.types";
import { supplierScraperSeed } from "../../../../scripts/seed-data/supplier-scrapers";

const CRUISE_URL =
  "https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848?shipCode=150013&cruiseDuration=14&noOfAdults=2&sailingDate=01Jan27";
const HOLIDAY_URL = "https://www.tui.co.uk/destinations/packages?airports[]=LGW";
const SCOPE = { orgId: "org-1" } as never;

const tuiRow = { id: "id-tui", supplier_key: "tui", supplier_name: "Tui", config: { deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "" }, captureOnly: true } };
const cruiseRow = {
  id: "id-cruise",
  supplier_key: "tui-cruise",
  supplier_name: "TUI Cruises (Marella)",
  config: { deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "/cruise/" }, captureOnly: true },
};

describe("resolveForUrl with two suppliers on one host", () => {
  const withRows = (rows: unknown[]) => vi.spyOn(scraperRepository, "findAllActive").mockResolvedValue(rows as never);
  beforeEach(() => vi.restoreAllMocks());

  it("resolves the cruise URL to tui-cruise in either row order", async () => {
    withRows([tuiRow, cruiseRow]);
    expect((await scraperService.resolveForUrl(CRUISE_URL, SCOPE)).supplierKey).toBe("tui-cruise");
    withRows([cruiseRow, tuiRow]);
    expect((await scraperService.resolveForUrl(CRUISE_URL, SCOPE)).supplierKey).toBe("tui-cruise");
  });

  it("resolves a holiday URL to tui", async () => {
    withRows([cruiseRow, tuiRow]);
    expect((await scraperService.resolveForUrl(HOLIDAY_URL, SCOPE)).supplierKey).toBe("tui");
  });

  it("still resolves the cruise URL to tui when it is the only TUI row", async () => {
    withRows([tuiRow]);
    expect((await scraperService.resolveForUrl(CRUISE_URL, SCOPE)).supplierKey).toBe("tui");
  });

  it("404s when nothing matches", async () => {
    withRows([cruiseRow]);
    await expect(scraperService.resolveForUrl(HOLIDAY_URL, SCOPE)).rejects.toMatchObject({ statusCode: 404 });
  });
});

const PAGE = [
  "Your holiday",
  "Accommodation",
  "Marella Discovery 2",
  "Total price £2,400.00",
  "14 nights",
  "Sailing 1 Jan 2027",
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
].join("\n");

const holidaySpec = (): ExtractionSpec =>
  ({
    version: 1,
    packageType: "package-holiday",
    fields: {
      accommodation: { from: "text", group: 1, regex: "NOPE (.+)" },
      no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
      sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
    },
  }) as ExtractionSpec;

describe("importFromPage on a cruise URL", () => {
  let upsert: ReturnType<typeof vi.spyOn>;
  const savedKey = process.env.EMAIL_ENCRYPTION_KEY;

  const run = (url: string, config: Partial<ScraperConfig>) => {
    vi.spyOn(scraperService, "resolveOrCreateForCapture").mockResolvedValue({
      resolved: {
        id: "id-tui",
        supplierKey: "tui",
        supplierName: "Tui",
        config: { captureOnly: true, deepLink: { hostIncludes: "tui.co.uk", pathIncludes: "" }, ...config },
        credentials: {},
      } as never,
      created: false,
    });
    return scraperService.importFromPage({ url, title: "Cruise", text: PAGE }, SCOPE);
  };

  beforeEach(() => {
    process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.restoreAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    upsert = vi.spyOn(scraperRepository, "upsertRepairCandidates").mockResolvedValue(undefined);
    extractFields.mockResolvedValue({ accommodation: { value: "Marella Discovery 2", evidence: "Marella Discovery 2" } });
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
    else process.env.EMAIL_ENCRYPTION_KEY = savedKey;
  });

  it("skips repair recording when a holiday spec reads a cruise URL (only tui exists)", async () => {
    await run(CRUISE_URL, { extraction: holidaySpec() });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("still records for a holiday URL on the same holiday spec (control)", async () => {
    await run(HOLIDAY_URL, { extraction: holidaySpec() });
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("applies config.specDefaults to a generated spec and passes the declared type to the generator", async () => {
    const generate = vi.spyOn(extractionAiService, "generateSpecFromDom").mockResolvedValue({
      version: 1,
      packageType: "package-holiday",
      constants: { tour_operator: "Wrong", currency: "GBP" },
      fields: { sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" } },
    } as ExtractionSpec);
    vi.spyOn(scraperRepository, "findArchivedSpec").mockResolvedValue(null);
    const persisted: Partial<ScraperConfig>[] = [];
    vi.spyOn(scraperService, "resolveOrCreateForCapture").mockResolvedValue({
      resolved: {
        id: "id-cruise",
        supplierKey: "tui-cruise",
        supplierName: "TUI Cruises (Marella)",
        config: { captureOnly: true, deepLink: cruiseRow.config.deepLink, specDefaults: { packageType: "cruise", constants: { tour_operator: "TUI" } } },
        credentials: {},
        persistConfig: async (patch: Partial<ScraperConfig>) => void persisted.push(patch),
      } as never,
      created: false,
    });
    const result = await scraperService.importFromPage({ url: CRUISE_URL, title: "Cruise", text: PAGE }, SCOPE);
    expect(generate.mock.calls[0][2]).toBe("cruise");
    expect(result.specGenerated).toBe(true);
    const spec = persisted[0].extraction as ExtractionSpec;
    expect(spec.packageType).toBe("cruise");
    expect(spec.constants).toEqual({ tour_operator: "TUI", currency: "GBP" });
    expect(persisted[0].specNeedsReview).toBe(true);
  });

  it("plans cruise fields when the spec declares nothing but config.specDefaults says cruise", async () => {
    const spec = { version: 1, fields: { accommodation: { from: "text", group: 1, regex: "NOPE (.+)" } } } as ExtractionSpec;
    await run(CRUISE_URL, { extraction: spec, specDefaults: { packageType: "cruise" } });
    expect(extractFields.mock.calls[0][1].packageType).toBe("cruise");
  });
});

describe("spec archive scoping between suppliers on one host", () => {
  beforeEach(() => vi.restoreAllMocks());

  // A tiny in-memory archive keyed exactly like the repository (one row per key).
  const memoryArchive = () => {
    const store = new Map<string, { extraction: unknown; approved: boolean }>();
    vi.spyOn(scraperRepository, "findArchivedSpec").mockImplementation(async (key: string) => (store.get(key) as never) ?? null);
    vi.spyOn(scraperRepository, "archiveSpec").mockImplementation(async (d) => void store.set(d.hostIncludes, { extraction: d.extraction, approved: d.approved }));
    return store;
  };
  const holiday = { version: 1, fields: {}, packageType: "package-holiday" };
  const cruise = { version: 1, fields: {}, packageType: "cruise" };

  it("archives each supplier under its own key, so neither overwrites the other", async () => {
    const store = memoryArchive();
    vi.spyOn(scraperRepository, "findById").mockImplementation(async (id: string) => {
      const base = id === "id-tui" ? tuiRow : cruiseRow;
      return { ...base, config: { ...base.config, extraction: id === "id-tui" ? holiday : cruise } } as never;
    });
    vi.spyOn(scraperRepository, "mergeConfig").mockResolvedValue({ ...tuiRow, config: {}, encrypted_credentials: null } as never);
    await scraperService.approveSpec("id-tui", SCOPE, true);
    await scraperService.approveSpec("id-cruise", SCOPE, true);
    expect([...store.keys()].sort()).toEqual(["tui.co.uk", "tui.co.uk|/cruise/"]);
    expect((store.get("tui.co.uk")?.extraction as ExtractionSpec).packageType).toBe("package-holiday");
    expect((store.get("tui.co.uk|/cruise/")?.extraction as ExtractionSpec).packageType).toBe("cruise");
  });

  it("a tui-cruise supplier with no spec never restores the archived TUI holiday spec", async () => {
    const store = memoryArchive();
    store.set("tui.co.uk", { extraction: holiday, approved: true });
    const generate = vi.spyOn(extractionAiService, "generateSpecFromDom").mockResolvedValue(cruise as ExtractionSpec);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(scraperService, "resolveOrCreateForCapture").mockResolvedValue({
      resolved: { id: "id-cruise", supplierKey: "tui-cruise", supplierName: "TUI Cruises (Marella)", config: { captureOnly: true, deepLink: cruiseRow.config.deepLink }, credentials: {} } as never,
      created: false,
    });
    const result = await scraperService.importFromPage({ url: CRUISE_URL, title: "Cruise", text: PAGE }, SCOPE);
    expect(result.specRestored).toBe(false);
    expect(result.specGenerated).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("an existing single-supplier host still finds its legacy host-keyed archive", async () => {
    const store = memoryArchive();
    store.set("tui.co.uk", { extraction: holiday, approved: true });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(scraperService, "resolveOrCreateForCapture").mockResolvedValue({
      resolved: { id: "id-tui", supplierKey: "tui", supplierName: "Tui", config: { captureOnly: true, deepLink: tuiRow.config.deepLink }, credentials: {} } as never,
      created: false,
    });
    const result = await scraperService.importFromPage({ url: HOLIDAY_URL, title: "Holiday", text: PAGE }, SCOPE);
    expect(result.specRestored).toBe(true);
  });
});

describe("supplier seed", () => {
  const keys = supplierScraperSeed.map((s) => s.supplierKey);

  it("has unique, ascending supplier keys", () => {
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });

  it("tui-cruise is a capture-only cruise supplier on the /cruise/ path with no hand-written rules", () => {
    const seed = supplierScraperSeed.find((s) => s.supplierKey === "tui-cruise");
    expect(seed).toBeDefined();
    expect(seed?.adapterType).toBe("dom");
    expect(seed?.config.deepLink).toEqual({ hostIncludes: "tui.co.uk", pathIncludes: "/cruise/" });
    expect(seed?.config.auth).toEqual({ type: "none" });
    expect(seed?.config.captureOnly).toBe(true);
    expect(seed?.config.specNeedsReview).toBe(true);
    expect(seed?.config.extraction).toBeUndefined();
    expect(seed?.config.specDefaults).toEqual({ packageType: "cruise", constants: { tour_operator: "TUI" } });
  });

  it("leaves the existing tui seed on the catch-all path", () => {
    expect(supplierScraperSeed.find((s) => s.supplierKey === "tui")?.config.deepLink.pathIncludes).toBe("");
  });
});
