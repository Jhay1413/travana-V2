import { beforeEach, describe, expect, it, vi } from "vitest";

const { recordUsage, scrape, scrapeQuoteFromLink } = vi.hoisted(() => ({
  recordUsage: vi.fn(),
  scrape: vi.fn(),
  scrapeQuoteFromLink: vi.fn(),
}));
vi.mock("../usage/usage.service", () => ({ usageService: { recordUsage, checkAiAllowed: vi.fn(), recordAiUsage: vi.fn() } }));
vi.mock("./adapters", () => ({ getAdapter: () => ({ scrape }) }));
vi.mock("./scraper.repository", () => ({
  scraperRepository: new Proxy({} as Record<string, unknown>, {
    get: (cache, name: string) => (cache[name] ??= vi.fn().mockResolvedValue(null)),
  }),
}));
vi.mock("../easyjet/easyjet.service", () => ({ easyjetService: { scrapeQuoteFromLink } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));

import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { scraperService } from "./scraper.service";

const URL_ = "https://www.acme.test/deal/1";
const SCOPE = { orgId: "org-1", userId: "user-1", branchId: "branch-1" } as Scope;
const PAGE = [
  "Hotel Sol Playa",
  "Total price £1,200.00",
  "7 nights Half Board",
  "Departing 12 May 2028",
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
].join("\n");

const resolved = (supplierName = "Acme Holidays") =>
  ({
    supplierKey: "acme",
    supplierName,
    config: {
      captureOnly: true,
      deepLink: { hostIncludes: "acme.test", pathIncludes: "" },
      extraction: {
        version: 1,
        fields: {
          accommodation: { from: "text", group: 1, regex: "(Hotel Sol Playa)" },
          no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
          travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
          sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
        },
      },
    },
    credentials: {},
  }) as never;

const importPage = (orgId: string | null, userId: string | null = "user-1") =>
  scraperService.importFromPage(
    { url: URL_, title: "Acme deal", text: PAGE, supplierKey: "acme" },
    { orgId, userId } as never,
    userId ?? undefined,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  recordUsage.mockReset().mockResolvedValue(undefined);
  scrape.mockReset().mockResolvedValue({ accommodation: "Hotel Sol Playa" });
  scrapeQuoteFromLink.mockReset().mockResolvedValue({ accommodation: "Hotel Sol Playa" });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(scraperService, "resolveByKey").mockResolvedValue(resolved());
});

describe("deal scrape usage: URL import", () => {
  it("records one scrape typed by the supplier, for the agent", async () => {
    await scraperService.scrapeFromUrl(URL_, SCOPE, undefined, "acme");
    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith({
      orgId: "org-1",
      metric: "scrape",
      type: "acme holidays",
      source: "manual",
      userId: "user-1",
      branchId: "branch-1",
    });
  });

  it("cuts a long supplier name to 40 characters", async () => {
    vi.spyOn(scraperService, "resolveByKey").mockResolvedValue(resolved("A".repeat(60)));
    await scraperService.scrapeFromUrl(URL_, SCOPE, undefined, "acme");
    expect(recordUsage.mock.calls[0][0].type).toBe("a".repeat(40));
  });

  it("types the env easyJet fallback by host", async () => {
    vi.spyOn(scraperService, "resolveForUrl").mockRejectedValue(new AppError("none", 404));
    vi.stubEnv("EASYJET_TRADE_USERNAME", "u");
    vi.stubEnv("EASYJET_TRADE_PASSWORD", "p");
    await scraperService.scrapeFromUrl("https://www.easyjet.com/en/holidays/x", SCOPE);
    vi.unstubAllEnvs();
    expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({ type: "www.easyjet.com" }));
  });

  it("records nothing when the scrape fails", async () => {
    scrape.mockRejectedValue(new Error("portal down"));
    await expect(scraperService.scrapeFromUrl(URL_, SCOPE, undefined, "acme")).rejects.toThrow("portal down");
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it("still returns the deal when recording fails", async () => {
    recordUsage.mockRejectedValue(new Error("db"));
    await expect(scraperService.scrapeFromUrl(URL_, SCOPE, undefined, "acme")).resolves.toHaveProperty("quote");
  });
});

describe("deal scrape usage: bookmarklet import", () => {
  it("records one scrape for an agency", async () => {
    await importPage("org-1");
    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", metric: "scrape", type: "acme holidays", source: "manual", userId: "user-1" }),
    );
  });

  it("records nothing without an agency (deal finder)", async () => {
    await importPage(null);
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it("records nothing when the import is refused", async () => {
    await expect(
      scraperService.importFromPage({ url: URL_, title: "x", text: "too short", supplierKey: "acme" }, { orgId: "org-1" }),
    ).rejects.toThrow();
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it("does not count saving field picks", async () => {
    await scraperService.savePicks({ url: URL_, title: "x", text: PAGE, supplierKey: "acme", picked: [] }, SCOPE, "user-1");
    expect(recordUsage).not.toHaveBeenCalled();
  });
});
