import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEAL_FINDER_ENDPOINTS } from "@/api/endpoints";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/api/client/axios-client", () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));

const { buildDealFinderListQuery, dealFinderApi, MAX_SEARCH_LENGTH, toTourOperator } = await import("./deal-finder.api");
const { DEAL_FINDER_FORM_SOURCES } = await import("./use-deal-finder-queries");

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

describe("DEAL_FINDER_FORM_SOURCES", () => {
  it("imports, maps ids and uploads through the /deal-finder endpoints", async () => {
    post.mockResolvedValue({ data: { message: "ok", data: {} } });
    await DEAL_FINDER_FORM_SOURCES.importPage({ url: "https://a.test", text: "t" });
    expect(post.mock.calls[0][0]).toBe(DEAL_FINDER_ENDPOINTS.importPage);
    post.mockResolvedValue({ data: { data: { countryId: "c" } } });
    await DEAL_FINDER_FORM_SOURCES.mapToIds({ country: "Spain" });
    expect(post.mock.calls[1][0]).toBe(DEAL_FINDER_ENDPOINTS.mapToIds);
    expect(DEAL_FINDER_FORM_SOURCES.presignUrl).toBe(DEAL_FINDER_ENDPOINTS.presign);
  });

  it("reads its lookups from the /deal-finder endpoints", async () => {
    get.mockResolvedValue({ data: [] });
    await dealFinderApi.airports();
    await dealFinderApi.tourOperators();
    await dealFinderApi.supplierScrapers();
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      DEAL_FINDER_ENDPOINTS.airports,
      DEAL_FINDER_ENDPOINTS.tourOperators,
      DEAL_FINDER_ENDPOINTS.supplierScrapers,
    ]);
  });
});

describe("toTourOperator", () => {
  it("fills the agency-only fields the catalogue does not have", () => {
    expect(
      toTourOperator({ id: "t1", linkId: null, name: "TUI", logo_url: null, code: "TUI", commission_percentage: null, balance_due_weeks: null, is_active: true }),
    ).toEqual({ id: "t1", linkId: "", name: "TUI", logo_url: null, code: "TUI", commission_percentage: null, balance_due_weeks: 0, is_active: true });
  });
});

describe("buildDealFinderListQuery", () => {
  it("trims, leaves out the defaults and caps the search", () => {
    expect(buildDealFinderListQuery({ page: 1, pageSize: 24, search: "  ", owner: "all" })).toEqual({ page: 1, pageSize: 24 });
    const q = buildDealFinderListQuery({ page: 3, pageSize: 24, search: "x".repeat(300), destination: " Bali ", owner: "mine" });
    expect(String(q.search)).toHaveLength(MAX_SEARCH_LENGTH);
    expect(q).toMatchObject({ page: 3, destination: "Bali", owner: "mine" });
  });
});
