import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAirports, useMostUsedDepartureAirportIds, useTourOperators } from "@/hooks/queries";
import { useSupplierScrapers } from "@/features/supplier-scraper";
import { pageCaptureImportApi } from "@/features/quote/api/page-capture-import.api";
import { STAFF_IMPORT_PAGE_URL, STAFF_MAP_TO_IDS_URL, STAFF_PRESIGN_URL } from "@/api/endpoints";
import { DEFAULT_QUOTE_FORM_SOURCES } from "./form-sources";

const post = vi.fn();
vi.mock("@/api/client/axios-client", () => ({
  default: { post: (...args: unknown[]) => post(...args) },
}));

beforeEach(() => post.mockReset());

describe("DEFAULT_QUOTE_FORM_SOURCES (what every staff form uses)", () => {
  it("reads the same lookup hooks as before", () => {
    expect(DEFAULT_QUOTE_FORM_SOURCES.useTourOperators).toBe(useTourOperators);
    expect(DEFAULT_QUOTE_FORM_SOURCES.useAirports).toBe(useAirports);
    expect(DEFAULT_QUOTE_FORM_SOURCES.useMostUsedDepartureAirportIds).toBe(useMostUsedDepartureAirportIds);
    expect(DEFAULT_QUOTE_FORM_SOURCES.useSupplierScrapers).toBe(useSupplierScrapers);
  });

  it("imports through the staff import function", () => {
    expect(DEFAULT_QUOTE_FORM_SOURCES.importPage).toBe(pageCaptureImportApi.import);
  });

  it("maps ids through the staff endpoint", async () => {
    post.mockResolvedValueOnce({ data: { success: true, data: { countryId: "c1" } } });
    const result = await DEFAULT_QUOTE_FORM_SOURCES.mapToIds({ country: "Spain" });
    expect(post).toHaveBeenCalledWith(STAFF_MAP_TO_IDS_URL, { country: "Spain" });
    expect(STAFF_MAP_TO_IDS_URL).toBe("/api/v2/json-mapper/map-to-ids");
    expect(result).toEqual({ countryId: "c1" });
  });

  it("imports a page through the staff endpoint", async () => {
    post.mockResolvedValueOnce({ data: { message: "ok", data: { sales_price: 1 } } });
    await DEFAULT_QUOTE_FORM_SOURCES.importPage({ url: "https://a.test", text: "t" });
    expect(post.mock.calls[0][0]).toBe(STAFF_IMPORT_PAGE_URL);
    expect(STAFF_IMPORT_PAGE_URL).toBe("/api/v2/scrapers/import-page");
  });

  it("uploads through the staff presign endpoint", () => {
    expect(DEFAULT_QUOTE_FORM_SOURCES.presignUrl).toBe("/api/v2/quotes/images/presign");
    expect(STAFF_PRESIGN_URL).toBe("/api/v2/quotes/images/presign");
  });
});
