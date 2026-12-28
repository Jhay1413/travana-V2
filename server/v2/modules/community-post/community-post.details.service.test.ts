import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppError } from "../../utils/error-handler";

const mocks = vi.hoisted(() => ({
  repo: { findVisibleById: vi.fn() },
  lookup: { getPackageTypes: vi.fn(), getBoardBasis: vi.fn(), getRoomTypes: vi.fn(), getAccommodations: vi.fn(), getResorts: vi.fn(), getDestinations: vi.fn(), getParks: vi.fn(), getLodges: vi.fn(), getCountries: vi.fn() },
  airports: { findById: vi.fn() },
  operators: { listActiveCatalogue: vi.fn() },
}));
vi.mock("./community-post.repository", () => ({ communityPostRepository: mocks.repo }));
vi.mock("../../lookup/lookup.service", () => ({ lookupService: mocks.lookup }));
vi.mock("../../settings/airport/airport.service", () => ({ airportSettingsService: mocks.airports }));
vi.mock("../tour-operator/tour-operator.service", () => ({ tourOperatorService: mocks.operators }));

import { communityPostDetailsService } from "./community-post.details.service";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const post = (over: Record<string, unknown> = {}) => ({
  id: "c1", title: "T", destination: "Majorca", country: "Spain", hotel_name: "Hotel Sol", tour_operator: "Jet2 Holidays", board_basis: "All Inclusive",
  nights: 7, travel_date: "2027-06-01", form_values: null, ...over,
});

beforeEach(() => vi.resetAllMocks());

describe("communityPostDetailsService.getDetails", () => {
  it("404s when the post is not visible", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(null);
    await expect(communityPostDetailsService.getDetails("c1")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("a scraped deal makes no catalogue lookups", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post());
    const d = await communityPostDetailsService.getDetails("c1");
    expect(d.stay?.hotelName).toBe("Hotel Sol");
    for (const fn of Object.values(mocks.lookup)) expect(fn).not.toHaveBeenCalled();
    expect(mocks.airports.findById).not.toHaveBeenCalled();
    expect(mocks.operators.listActiveCatalogue).not.toHaveBeenCalled();
  });

  it("resolves a saved form's ids through the lookup, airport and operator services", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(
      post({ form_values: { packageType: U(1), tourOperatorId: U(2), accommodationId: U(3), boardBasisId: U(4), outboundDepartAirportId: U(5), outboundArriveAirportId: U(6), outboundDepartDate: "2027-06-01" } }),
    );
    mocks.lookup.getPackageTypes.mockResolvedValue([{ id: U(1), name: "Package Holiday" }]);
    mocks.operators.listActiveCatalogue.mockResolvedValue([{ id: U(2), name: "TUI" }, { id: U(99), name: "Other" }]);
    mocks.lookup.getAccommodations.mockResolvedValue([{ id: U(3), name: "Grand", star_rating: 5, resort_name: "Alcudia", destination_name: "Majorca", country_id: U(7) }]);
    mocks.lookup.getBoardBasis.mockResolvedValue([{ id: U(4), type: "Half Board" }]);
    mocks.lookup.getCountries.mockResolvedValue([{ id: U(7), country_name: "Spain" }]);
    mocks.airports.findById.mockImplementation(async (id: string) => {
      if (id === U(5)) return { airport_code: "MAN", airport_name: "Manchester" };
      throw new AppError("Airport not found", 404);
    });
    const d = await communityPostDetailsService.getDetails("c1");
    expect(mocks.lookup.getAccommodations).toHaveBeenCalledWith({ ids: [U(3)] });
    expect(mocks.lookup.getCountries).toHaveBeenCalledWith({ ids: [U(7)] });
    expect(d.tourOperator).toBe("TUI");
    expect(d.stay).toMatchObject({ hotelName: "Grand", starRating: 5, boardBasis: "Half Board", country: "Spain" });
    expect(d.flights?.outbound[0]).toMatchObject({ from: { code: "MAN", name: "Manchester" }, to: null });
  });

  it("an unexpected airport error is not swallowed", async () => {
    mocks.repo.findVisibleById.mockResolvedValue(post({ form_values: { outboundDepartAirportId: U(5) } }));
    mocks.airports.findById.mockRejectedValue(new Error("db down"));
    await expect(communityPostDetailsService.getDetails("c1")).rejects.toThrow("db down");
  });
});
