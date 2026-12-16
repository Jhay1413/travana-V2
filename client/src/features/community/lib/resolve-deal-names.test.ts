import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { defaultQuoteFormValues, type QuoteFormValues } from "@/features/quote";

vi.mock("@/features/lookups", async () => {
  const actual = await vi.importActual<typeof import("@/features/lookups/api/use-lookup-queries")>("@/features/lookups/api/use-lookup-queries");
  return {
    lookupKeys: actual.lookupKeys,
    lookupApi: {
      getCountries: async () => [{ id: "c1", country_name: "Spain", country_code: "ES" }],
      getDestinations: async () => [{ id: "d1", name: "Majorca" }],
      getResorts: async () => [{ id: "r1", name: "Alcudia" }],
      getAccommodations: async () => [{ id: "a1", name: "Iberostar" }],
      getBoardBasis: async () => [{ id: "b1", type: "All Inclusive" }],
      getLodges: async () => [{ id: "l1", lodge_name: "Lodge 4" }],
    },
  };
});

const { resolveDealNames } = await import("./resolve-deal-names");

const values = (patch: Partial<QuoteFormValues>): QuoteFormValues => ({ ...defaultQuoteFormValues, ...patch }) as QuoteFormValues;
const sources = (extra: object = {}) => ({
  queryClient: new QueryClient(),
  operators: [{ id: "t1", name: "TUI" }],
  airports: [{ id: "ap1", airport_name: "Manchester", airport_code: "MAN", country_id: "uk", createdAt: "" }],
  ...extra,
});

describe("resolveDealNames", () => {
  it("turns the form's catalogue ids into names", async () => {
    const names = await resolveDealNames(
      values({ country: "c1", destination: "d1", resort: "r1", accommodationId: "a1", boardBasisId: "b1", tourOperatorId: "t1", outboundDepartAirportId: "ap1", parkId: "p1", lodgeId: "l1" }),
      sources(),
    );
    expect(names).toEqual({
      country: "Spain",
      destination: "Majorca",
      resort: "Alcudia",
      accommodation: "Iberostar",
      lodge: "Lodge 4",
      tourOperator: "TUI",
      departureAirport: "Manchester (MAN)",
      boardBasis: "All Inclusive",
    });
  });

  it("returns null for anything not chosen or not found, without throwing", async () => {
    const names = await resolveDealNames(values({ destination: "unknown" }), sources());
    expect(names.destination).toBeNull();
    expect(names.country).toBeNull();
    expect(names.tourOperator).toBeNull();
    expect(names.departureAirport).toBeNull();
  });
});
