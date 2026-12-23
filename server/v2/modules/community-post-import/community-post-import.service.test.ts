import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  ingest: { upsert: vi.fn() },
  mapper: { mapJsonToIds: vi.fn() },
  packageType: { findByName: vi.fn() },
  country: { findById: vi.fn() },
  isellRepo: { findLodgesByName: vi.fn(), findCruiseLineAndShip: vi.fn() },
  mapperRepo: { findLodgeByCode: vi.fn(), findParkByName: vi.fn() },
}));
vi.mock("../isell-import/isell-import.repository", () => ({ isellImportRepository: mocks.isellRepo }));
vi.mock("../json-mapper/json-mapper.repository", () => ({ jsonMapperRepository: mocks.mapperRepo }));
vi.mock("../community-post-ingest/community-post-ingest.service", () => ({ communityPostIngestService: mocks.ingest }));
vi.mock("../json-mapper/json-mapper.service", () => ({ jsonMapperService: mocks.mapper }));
vi.mock("../../settings/country/country.service", () => ({ countrySettingsService: mocks.country }));
vi.mock("../../settings/package-type/package-type.service", () => ({ packageTypeSettingsService: mocks.packageType }));

import { AppError } from "../../utils/error-handler";
import { AKOYA_DEAL } from "./community-post-import.fixtures";
import { CRUISE_DEAL, HOT_TUB_DEAL } from "./community-post-import.kind-fixtures";
import { TUI_DEALS } from "./community-post-import.tui-fixtures";
import { communityPostImportService } from "./community-post-import.service";

const IDS = { countryId: "co1", destinationId: "de1", resortId: "re1", accommodationId: "ac1", boardBasisId: "bb1", tourOperatorId: "", outboundDepartAirportId: "a1", outboundArriveAirportId: "a2", inboundDepartAirportId: "a2", inboundArriveAirportId: "a1", warnings: ["Created new hotel"] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.mapper.mapJsonToIds.mockResolvedValue(IDS);
  mocks.country.findById.mockResolvedValue({ id: "co2", country_name: "Spain" });
  mocks.packageType.findByName.mockImplementation(async (name: string) => ({ id: name === "Hotel Only" ? "pt-hotel" : "pt-package", name }));
  mocks.ingest.upsert.mockResolvedValue({ id: "p1", externalId: "x", status: "active", outcome: "created" });
});

describe("importDeals", () => {
  it("saves the sample deal as a json-import post with the full form, and passes the mapper no agency", async () => {
    const out = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(out.totals).toEqual({ received: 1, created: 1, updated: 0, ignored: 0, failed: 0 });
    expect(out.results[0]).toEqual({ index: 0, externalId: "easyjet-holidays:grrh0136:2028-09-23:ncl:7n", title: "Akoya Sanctuary Suites", outcome: "created", warnings: ["Created new hotel"] });

    expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith(expect.objectContaining({ outboundDepartAirport: "NCL" }), null, "admin1", false);
    const [externalId, post, raw, options] = mocks.ingest.upsert.mock.calls[0];
    expect(externalId).toBe("easyjet-holidays:grrh0136:2028-09-23:ncl:7n");
    expect(post).toMatchObject({ price: "1828.00", priceBasis: "total", sourceUpdatedAt: null });
    expect(post.images).toHaveLength(10);
    expect(raw).toBe(AKOYA_DEAL);
    expect(options.source).toBe("json-import");
    expect(options.formValues).toMatchObject({ packageType: "pt-package", price: 1828, pricePerPerson: 914, tourOperatorId: "", accommodationId: "ac1" });
  });

  it("reports an update when the deal was imported before", async () => {
    mocks.ingest.upsert.mockResolvedValue({ id: "p1", externalId: "x", status: "active", outcome: "updated" });
    const out = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(out.results[0].outcome).toBe("updated");
    expect(out.totals.updated).toBe(1);
  });

  it("uses the Hotel Only type for a deal with no flights", async () => {
    await communityPostImportService.importDeals([{ ...AKOYA_DEAL, flights: undefined }], "admin1");
    expect(mocks.ingest.upsert.mock.calls[0][3].formValues.packageType).toBe("pt-hotel");
  });

  it("falls back to Package Holiday when Hotel Only is not set up", async () => {
    mocks.packageType.findByName.mockImplementation(async (name: string) => (name === "Hotel Only" ? null : { id: "pt-package", name }));
    await communityPostImportService.importDeals([{ ...AKOYA_DEAL, flights: undefined }], "admin1");
    expect(mocks.ingest.upsert.mock.calls[0][3].formValues.packageType).toBe("pt-package");
  });

  it("one bad deal never fails the others", async () => {
    mocks.ingest.upsert.mockRejectedValueOnce(new Error("db down")).mockResolvedValue({ id: "p2", externalId: "y", status: "active", outcome: "created" });
    const bad = { hotel: { name: "No price" } };
    const out = await communityPostImportService.importDeals([bad, AKOYA_DEAL, AKOYA_DEAL, "junk"], "admin1");
    expect(out.results.map((r) => r.outcome)).toEqual(["failed", "failed", "created", "failed"]);
    expect(out.results[0]).toMatchObject({ index: 0, externalId: null, title: "No price" });
    expect(out.results[0].error).toContain("source");
    expect(out.results[1].error).toBe("Could not save this deal");
    expect(out.results[1].externalId).toBe("easyjet-holidays:grrh0136:2028-09-23:ncl:7n");
    expect(out.totals).toEqual({ received: 4, created: 1, updated: 0, ignored: 0, failed: 3 });
  });

  it("shows an AppError's own message for that deal", async () => {
    mocks.packageType.findByName.mockResolvedValue(null);
    const out = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(out.results[0]).toMatchObject({ outcome: "failed", error: 'The "Package Holiday" holiday type is not set up' });
  });

  it("warns that a non-GBP deal cannot be added by agencies, but still imports it", async () => {
    const out = await communityPostImportService.importDeals([{ ...AKOYA_DEAL, price: { currency: "EUR", total: 900 } }], "admin1");
    expect(out.results[0].outcome).toBe("created");
    expect(out.results[0].warnings.join(" ")).toContain("EUR");
  });

  it("does not turn a thrown AppError into a generic message", async () => {
    mocks.ingest.upsert.mockRejectedValue(new AppError("Community post not found", 404));
    const out = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(out.results[0].error).toBe("Community post not found");
  });

  describe("TUI export deals", () => {
    it("keeps the Saritas 7n and 11n stays apart, fills the country and the hook, and honours deal_type", async () => {
      mocks.mapper.mapJsonToIds.mockResolvedValue({ ...IDS, countryId: "co2", warnings: [] });
      const out = await communityPostImportService.importDeals(TUI_DEALS, "admin1");
      expect(out.totals).toMatchObject({ received: 4, created: 4, failed: 0 });
      const ids = out.results.map((r) => r.externalId);
      expect(new Set(ids).size).toBe(4);
      expect(ids[0]).toMatch(/:2027-07-29:ncl:7n$/);
      expect(ids[1]).toMatch(/:2027-07-29:ncl:11n$/);

      const posts = mocks.ingest.upsert.mock.calls.map((c) => c[1]);
      expect(posts[2].hook).toBe("Great Deal 26% off, SALE £100");
      expect(posts[3]).toMatchObject({ country: "Spain", hook: "SALE £100", holidayType: "Package Holiday" });
      expect(posts[2].country).toBe("Turkey");
      expect(mocks.country.findById).toHaveBeenCalledTimes(1);
      expect(mocks.country.findById).toHaveBeenCalledWith("co2");
    });
  });

  it("does not look the country up when the file has one", async () => {
    await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(mocks.country.findById).not.toHaveBeenCalled();
    expect(mocks.ingest.upsert.mock.calls[0][1].country).toBe("Greece");
  });

  it("leaves the country empty and warns when nothing resolves", async () => {
    const noCountry = { ...AKOYA_DEAL, destination: { destination: "Nowhere" } };
    mocks.mapper.mapJsonToIds.mockResolvedValue({ ...IDS, countryId: "", warnings: [] });
    const out = await communityPostImportService.importDeals([noCountry], "admin1");
    expect(mocks.ingest.upsert.mock.calls[0][1].country).toBeNull();
    expect(out.results[0].warnings).toContain("No country: the deal will show under Other");
    mocks.mapper.mapJsonToIds.mockResolvedValue({ ...IDS, countryId: "gone", warnings: [] });
    mocks.country.findById.mockRejectedValue(new AppError("Country not found", 404));
    const again = await communityPostImportService.importDeals([noCountry], "admin1");
    expect(again.results[0].warnings).toContain("No country: the deal will show under Other");
  });

  it("uses the stated deal_type for the package type, and ignores flights of a Hotel Only deal with a warning", async () => {
    const out = await communityPostImportService.importDeals([{ ...AKOYA_DEAL, deal_type: "Hotel Only" }], "admin1");
    const [, post, , options] = mocks.ingest.upsert.mock.calls[0];
    expect(post.holidayType).toBe("Hotel Only");
    expect(options.formValues.packageType).toBe("pt-hotel");
    expect(options.formValues).not.toHaveProperty("outboundDepartAirportId");
    expect(out.results[0].warnings.join(" ")).toContain("flights");
    expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledTimes(1);
  });

  it("uses Package Holiday for a stated Package Holiday deal without flights", async () => {
    await communityPostImportService.importDeals([{ ...AKOYA_DEAL, deal_type: "Package Holiday", flights: undefined }], "admin1");
    expect(mocks.ingest.upsert.mock.calls[0][3].formValues.packageType).toBe("pt-package");
  });

  it("fails a cruise or hot tub deal missing its section without calling the mapper", async () => {
    const out = await communityPostImportService.importDeals([{ ...AKOYA_DEAL, deal_type: "Cruise Package" }, { ...AKOYA_DEAL, deal_type: "Hot Tub Break" }], "admin1");
    expect(out.results.map((r) => r.error)).toEqual(["cruise.cruise_line is required", "lodge.park_name is required"]);
    expect(mocks.mapper.mapJsonToIds).not.toHaveBeenCalled();
  });

  describe("Cruise Package", () => {
    beforeEach(() => {
      mocks.packageType.findByName.mockImplementation(async (name: string) => ({ id: `pt-${name}`, name }));
      mocks.isellRepo.findCruiseLineAndShip.mockResolvedValue({ cruiseLine: "Sample Cruises Ltd", ship: "Sample Serenade" });
      // The mapper resolves the pre hotel but not the post hotel.
      mocks.mapper.mapJsonToIds.mockResolvedValue({ ...IDS, accommodationId: "", warnings: [], extraAccommodations: [{ accommodationId: "hotel-pre" }, { accommodationId: "" }] });
    });

    it("saves a fly-cruise as a Cruise Package post with the cruise section and the resolved pre hotel", async () => {
      const out = await communityPostImportService.importDeals([CRUISE_DEAL], "admin1");
      expect(out.results[0]).toMatchObject({ outcome: "created", title: "Western Med Escape", externalId: "cruise-holidays-direct:sample-serenade:2027-06-12:7n:man" });
      expect(out.results[0].warnings).toEqual(["The post-cruise hotel was not found in the hotel list and was left out: Missing Post Hotel"]);
      expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith(expect.objectContaining({ extraAccommodations: [{ accommodation: "Harbour View Hotel" }, { accommodation: "Missing Post Hotel" }], outboundDepartAirport: "MAN" }), null, "admin1", false);
      expect(mocks.mapper.mapJsonToIds.mock.calls[0][0]).not.toHaveProperty("accommodation");
      const [, post, , options] = mocks.ingest.upsert.mock.calls[0];
      expect(post).toMatchObject({ title: "Western Med Escape", hotelName: "Sample Serenade", holidayType: "Cruise Package", country: "Spain", nights: 7, departureAirport: "Manchester (MAN)" });
      expect(options.formValues).toMatchObject({
        packageType: "pt-Cruise Package", cruiseLine: "Sample Cruises Ltd", shipName: "Sample Serenade", cruiseDate: "2027-06-12", cruiseTitle: "Western Med Escape",
        cabinType: "Balcony", embarkation: "Barcelona", debarkation: "Barcelona", cruiseOnly: false, preCruiseStay: 1, postCruiseStay: 0, accommodationId: "",
        outboundDepartAirportId: "a1",
      });
      expect(options.formValues.cruiseItinerary).toEqual([
        { day: 1, description: "Barcelona", subDescription: "Depart 17:00" },
        { day: 2, description: "At sea", subDescription: "" },
        { day: 3, description: "Marseille", subDescription: "Arrive 08:00, Depart 18:00" },
      ]);
      expect(options.formValues.extraAccommodations).toEqual([expect.objectContaining({ accommodationId: "hotel-pre", cruiseStay: "pre", noOfNights: 1, checkInDate: "2027-06-11" })]);
    });

    it("keeps the file's cruise line and ship with warnings when the catalogue does not know them, and marks a flightless cruise cruise-only", async () => {
      mocks.isellRepo.findCruiseLineAndShip.mockResolvedValue({ cruiseLine: null, ship: null });
      const { flights: _flights, ...noFlights } = CRUISE_DEAL;
      const out = await communityPostImportService.importDeals([noFlights], "admin1");
      expect(out.results[0].externalId).toBe("cruise-holidays-direct:sample-serenade:2027-06-12:7n");
      expect(out.results[0].warnings).toEqual(expect.arrayContaining(["Cruise line not in the cruise line list: Sample Cruises", "Ship not in the ship list: Sample Serenade"]));
      expect(mocks.ingest.upsert.mock.calls[0][3].formValues).toMatchObject({ cruiseLine: "Sample Cruises", shipName: "Sample Serenade", cruiseOnly: true });
      expect(mocks.ingest.upsert.mock.calls[0][3].formValues).not.toHaveProperty("outboundDepartAirportId");
    });

    it("fails with a clear message when the Cruise Package type is not set up", async () => {
      mocks.packageType.findByName.mockResolvedValue(null);
      const out = await communityPostImportService.importDeals([CRUISE_DEAL], "admin1");
      expect(out.results[0]).toMatchObject({ outcome: "failed", error: 'The "Cruise Package" holiday type is not set up' });
    });
  });

  describe("Hot Tub Break", () => {
    beforeEach(() => {
      mocks.packageType.findByName.mockImplementation(async (name: string) => ({ id: `pt-${name}`, name }));
      mocks.mapper.mapJsonToIds.mockResolvedValue({ ...IDS, accommodationId: "", warnings: [] });
      mocks.mapperRepo.findLodgeByCode.mockResolvedValue({ id: "lodge1", park_id: "park1" });
    });

    it("saves a lodge matched by code, with its park, pets, no flights, and the lodge as the hotel name", async () => {
      const out = await communityPostImportService.importDeals([HOT_TUB_DEAL], "admin1");
      expect(out.results[0]).toMatchObject({ outcome: "created", title: "Lumiere VIP, Snainton Lodges", externalId: "hoseasons:lp27928:2027-03-05:3n" });
      expect(out.results[0].warnings).toEqual(["Hot Tub Break deal: the flights in the file were ignored"]);
      expect(mocks.mapper.mapJsonToIds).toHaveBeenCalledWith(expect.objectContaining({ country: "United Kingdom", destination: "Yorkshire" }), null, "admin1", false);
      expect(mocks.mapper.mapJsonToIds.mock.calls[0][0]).not.toHaveProperty("accommodation");
      const [, post, , options] = mocks.ingest.upsert.mock.calls[0];
      expect(post).toMatchObject({ title: "Lumiere VIP, Snainton Lodges", hotelName: "Lumiere VIP", holidayType: "Hot Tub Break", country: "United Kingdom", departureAirport: null });
      expect(options.formValues).toMatchObject({ packageType: "pt-Hot Tub Break", lodgeId: "lodge1", parkId: "park1", pets: 1, accommodationId: "" });
      expect(options.formValues).not.toHaveProperty("outboundDepartAirportId");
      expect(mocks.isellRepo.findLodgesByName).not.toHaveBeenCalled();
    });

    it("falls back to the lodge name inside the park when the code is unknown", async () => {
      mocks.mapperRepo.findLodgeByCode.mockResolvedValue(null);
      mocks.isellRepo.findLodgesByName.mockResolvedValue([
        { lodgeId: "lodge2", lodgeName: "Lumiere VIP", lodgeCode: "LP1", parkId: "park2", parkName: "Snainton Lodges", parkLocation: null, parkCity: null, parkCounty: null, createdAt: null },
        { lodgeId: "lodge3", lodgeName: "Lumiere VIP", lodgeCode: "LP2", parkId: "park3", parkName: "Elsewhere Park", parkLocation: null, parkCity: null, parkCounty: null, createdAt: null },
      ]);
      const out = await communityPostImportService.importDeals([HOT_TUB_DEAL], "admin1");
      expect(out.results[0].warnings).not.toContain("Lodge not found in the lodge list: Lumiere VIP");
      expect(mocks.ingest.upsert.mock.calls[0][3].formValues).toMatchObject({ lodgeId: "lodge2", parkId: "park2" });
    });

    it("still imports an unknown lodge with a warning, filling only a park it can find, and never creates a lodge", async () => {
      mocks.mapperRepo.findLodgeByCode.mockResolvedValue(null);
      mocks.isellRepo.findLodgesByName.mockResolvedValue([]);
      mocks.mapperRepo.findParkByName.mockResolvedValue({ id: "park9" });
      const out = await communityPostImportService.importDeals([HOT_TUB_DEAL], "admin1");
      expect(out.results[0].outcome).toBe("created");
      expect(out.results[0].warnings).toContain("Lodge not found in the lodge list: Lumiere VIP");
      expect(mocks.ingest.upsert.mock.calls[0][3].formValues).toMatchObject({ lodgeId: "", parkId: "park9" });
      expect(mocks.mapper.mapJsonToIds.mock.calls[0][0]).not.toHaveProperty("lodgeName");
    });
  });
});
