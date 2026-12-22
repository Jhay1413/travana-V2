import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { jsonMapperRepository } from "./json-mapper.repository";
import { jsonMapperService } from "./json-mapper.service";
import { geoInferenceAiService } from "./geo-inference.ai.service";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";

// End-to-end resolution order for the primary accommodation (the Jet2holidays
// "Cala Nova" import): global exact lookup → resolve the JSON's own
// country/destination/resort chain → retry within that resort → create there.

vi.mock("./json-mapper.repository", () => ({
  jsonMapperRepository: {
    findCountryByNames: vi.fn(),
    findCountryById: vi.fn(),
    findDestinationByName: vi.fn(),
    findResortByName: vi.fn(),
    findAccommodationByName: vi.fn(),
    getHierarchyFromAccommodation: vi.fn(),
    findBoardBasisByType: vi.fn(),
    findCatalogueOperatorByName: vi.fn(),
    findAirportByCodeOrName: vi.fn(),
    findRoomTypeByName: vi.fn(),
    findLodgeByCode: vi.fn(),
    findLodgeByName: vi.fn(),
    findParkByName: vi.fn(),
    findParkByCode: vi.fn(),
    createCountry: vi.fn(),
    createDestination: vi.fn(),
    createResort: vi.fn(),
    createAccommodation: vi.fn(),
    createBoardBasis: vi.fn(),
    createCatalogueOperator: vi.fn(),
    createRoomType: vi.fn(),
    createAirport: vi.fn(),
    createPark: vi.fn(),
    createLodge: vi.fn(),
  },
}));
vi.mock("../../settings/cruise/cruise.repository", () => ({ cruiseSettingsRepository: {} }));
vi.mock("../tour-operator/tour-operator-link.service", () => ({
  tourOperatorLinkService: { ensureLinkForOrg: vi.fn(), isOperatorLinked: vi.fn(), findLinkedOperatorByName: vi.fn() },
}));
vi.mock("../../settings/catalogue-history/catalogue-history.record", () => ({ recordCatalogueCreates: vi.fn() }));
// No live LLM: the inference service is mocked, default "no inference".
vi.mock("./geo-inference.ai.service", () => ({ geoInferenceAiService: { inferHierarchy: vi.fn() } }));

const recordMock = recordCatalogueCreates as unknown as Mock;
const repo = jsonMapperRepository as unknown as Record<string, Mock>;
const infer = geoInferenceAiService.inferHierarchy as unknown as Mock;

const CALA_NOVA_INPUT = {
  country: "Spain",
  destination: "Gran Canaria",
  resort: "Puerto Rico",
  accommodation: "Cala Nova",
};

beforeEach(() => {
  vi.clearAllMocks();
  repo.findCountryByNames.mockResolvedValue({ id: "country-es" });
  repo.findDestinationByName.mockResolvedValue({ id: "dest-gc" });
  repo.findResortByName.mockResolvedValue({ id: "resort-pr" });
  infer.mockResolvedValue(null);
});

describe("mapJsonToIds — primary accommodation resolution", () => {
  it("creates the accommodation under the JSON's own resort when nothing matches exactly", async () => {
    // Catalog has no exact "Cala Nova" anywhere (only look-alikes elsewhere),
    // and nothing similar inside Puerto Rico either.
    repo.findAccommodationByName.mockResolvedValue(null);
    repo.createAccommodation.mockResolvedValue({ id: "acc-new" });

    const result = await jsonMapperService.mapJsonToIds(CALA_NOVA_INPUT);

    expect(repo.findAccommodationByName).toHaveBeenNthCalledWith(1, "Cala Nova");
    expect(repo.findAccommodationByName).toHaveBeenNthCalledWith(2, "Cala Nova", "resort-pr");
    expect(repo.createAccommodation).toHaveBeenCalledWith("Cala Nova", "resort-pr");
    expect(result.accommodationId).toBe("acc-new");
    expect(result.countryId).toBe("country-es");
    expect(result.destinationId).toBe("dest-gc");
    expect(result.resortId).toBe("resort-pr");
    expect(result.warnings).toContain('Created new accommodation: "Cala Nova"');
  });

  it("reuses a near-name row inside the same resort instead of creating a duplicate", async () => {
    repo.findAccommodationByName.mockImplementation(async (_name: string, resortId?: string) =>
      resortId === "resort-pr" ? { id: "acc-apartments" } : null,
    );

    const result = await jsonMapperService.mapJsonToIds(CALA_NOVA_INPUT);

    expect(result.accommodationId).toBe("acc-apartments");
    expect(repo.createAccommodation).not.toHaveBeenCalled();
  });

  it("uses a global exact match (and its hierarchy) when one exists", async () => {
    repo.findAccommodationByName.mockResolvedValue({ id: "acc-exact" });
    repo.getHierarchyFromAccommodation.mockResolvedValue({
      resort: { id: "resort-x" },
      destination: { id: "dest-x" },
      country: { id: "country-x" },
    });

    const result = await jsonMapperService.mapJsonToIds(CALA_NOVA_INPUT);

    expect(repo.findAccommodationByName).toHaveBeenCalledTimes(1);
    expect(repo.findAccommodationByName).toHaveBeenCalledWith("Cala Nova");
    expect(result.accommodationId).toBe("acc-exact");
    expect(result.resortId).toBe("resort-x");
    expect(repo.createAccommodation).not.toHaveBeenCalled();
  });
});

describe("mapJsonToIds — AI hierarchy inference", () => {
  const CHELSEA = { accommodation: "Chelsea Hotel, Toronto" };
  const TORONTO = { country: "Canada", destination: "Toronto", resort: "Toronto" };
  const NO_HIERARCHY = ["Cannot create accommodation without country", "Cannot create accommodation without resort"];

  beforeEach(() => {
    repo.findAccommodationByName.mockResolvedValue(null);
    repo.findCountryByNames.mockResolvedValue(null);
    repo.findDestinationByName.mockResolvedValue(null);
    repo.findResortByName.mockResolvedValue(null);
    repo.createCountry.mockResolvedValue({ id: "c-new" });
    repo.createDestination.mockResolvedValue({ id: "d-new" });
    repo.createResort.mockResolvedValue({ id: "r-new" });
    repo.createAccommodation.mockResolvedValue({ id: "a-new" });
    repo.findAirportByCodeOrName.mockResolvedValue({ id: "airport-yyz" });
  });

  it("creates an inferred hierarchy for an accommodation-only deal and marks the warnings", async () => {
    infer.mockResolvedValue(TORONTO);

    const result = await jsonMapperService.mapJsonToIds(
      { ...CHELSEA, outboundArriveAirportName: "Toronto Pearson", quoteTitle: "Toronto city break" },
      "org-1",
    );

    expect(infer).toHaveBeenCalledTimes(1);
    expect(infer).toHaveBeenCalledWith(
      expect.objectContaining({ accommodation: "Chelsea Hotel, Toronto", arrivalAirportName: "Toronto Pearson", quoteTitle: "Toronto city break" }),
      "org-1",
    );
    expect(repo.createCountry).toHaveBeenCalledWith("Canada");
    expect(repo.createDestination).toHaveBeenCalledWith("Toronto", "c-new");
    expect(repo.createResort).toHaveBeenCalledWith("Toronto", "d-new");
    expect(repo.createAccommodation).toHaveBeenCalledWith("Chelsea Hotel, Toronto", "r-new");
    expect(result.accommodationId).toBe("a-new");
    expect(result.warnings).toContain('Created new country: "Canada" (inferred from accommodation)');
    expect(result.warnings).toContain('Created new destination: "Toronto" (inferred from accommodation)');
    expect(result.warnings).toContain('Created new resort: "Toronto" (inferred from accommodation)');
  });

  it("falls back to today's warnings and creates nothing when the AI returns null", async () => {
    infer.mockResolvedValue(null);

    const result = await jsonMapperService.mapJsonToIds(CHELSEA);

    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(repo.createAccommodation).not.toHaveBeenCalled();
    expect(result.accommodationId).toBe("");
    expect(result.warnings).toEqual(NO_HIERARCHY);
  });

  it("still succeeds with today's warnings when the AI call throws", async () => {
    infer.mockRejectedValue(new Error("timeout"));

    const result = await jsonMapperService.mapJsonToIds(CHELSEA);

    expect(result.accommodationId).toBe("");
    expect(result.warnings).toEqual(NO_HIERARCHY);
  });

  it("does not override a scraped country and passes it to the model as fixed context", async () => {
    infer.mockResolvedValue(TORONTO);
    repo.findCountryByNames.mockResolvedValue({ id: "c-us" });

    const result = await jsonMapperService.mapJsonToIds({ ...CHELSEA, country: "United States" });

    expect(infer).toHaveBeenCalledWith(expect.objectContaining({ country: "USA" }), undefined);
    expect(repo.findCountryByNames).toHaveBeenCalledWith(expect.arrayContaining(["USA", "United States"]));
    expect(repo.findCountryByNames).not.toHaveBeenCalledWith(expect.arrayContaining(["Canada"]));
    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(repo.createDestination).toHaveBeenCalledWith("Toronto", "c-us");
    expect(result.countryId).toBe("c-us");
    expect(result.warnings.some((w) => w.includes("country"))).toBe(false);
  });

  it("does not call the AI when the scrape already has the full chain", async () => {
    await jsonMapperService.mapJsonToIds({ ...CHELSEA, country: "Canada", destination: "Toronto", resort: "Toronto" });
    expect(infer).not.toHaveBeenCalled();
  });

  it("infers the country for a destination-only scrape and keeps the scraped destination", async () => {
    infer.mockResolvedValue({ country: "Canada", destination: "Greater Toronto", resort: "Downtown" });

    const result = await jsonMapperService.mapJsonToIds({ ...CHELSEA, destination: "Toronto", resort: "Toronto" });

    expect(infer).toHaveBeenCalledTimes(1);
    expect(repo.createCountry).toHaveBeenCalledWith("Canada");
    expect(repo.createDestination).toHaveBeenCalledWith("Toronto", "c-new");
    expect(repo.createResort).toHaveBeenCalledWith("Toronto", "d-new");
    expect(result.warnings).toContain('Created new country: "Canada" (inferred from accommodation)');
    expect(result.warnings).toContain('Created new destination: "Toronto"');
  });

  it("matches an AI-named country that already exists instead of duplicating it", async () => {
    infer.mockResolvedValue(TORONTO);
    repo.findCountryByNames.mockResolvedValue({ id: "c-ca" });
    repo.findDestinationByName.mockResolvedValue({ id: "d-to" });
    repo.findResortByName.mockResolvedValue({ id: "r-to" });

    const result = await jsonMapperService.mapJsonToIds(CHELSEA);

    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(repo.createDestination).not.toHaveBeenCalled();
    expect(repo.createResort).not.toHaveBeenCalled();
    expect(repo.createAccommodation).toHaveBeenCalledWith("Chelsea Hotel, Toronto", "r-to");
    expect(result.countryId).toBe("c-ca");
    expect(result.warnings).toContain('Matched existing country: "Canada" (inferred from accommodation)');
  });

  it("asks the AI once when the same accommodation appears on several line items", async () => {
    infer.mockResolvedValue(TORONTO);

    await jsonMapperService.mapJsonToIds({
      ...CHELSEA,
      extraAccommodations: [{ accommodation: "Chelsea Hotel, Toronto" }, { accommodation: "chelsea hotel, toronto" }],
    });

    expect(infer).toHaveBeenCalledTimes(1);
    expect(repo.createCountry).toHaveBeenCalledTimes(1);
  });
});

describe("mapJsonToIds — country catalogue gate", () => {
  const HOTEL = { accommodation: "Some Hotel", destination: "Dest", resort: "Resort" };

  beforeEach(() => {
    repo.findAccommodationByName.mockResolvedValue(null);
    repo.findCountryByNames.mockResolvedValue(null);
    repo.findDestinationByName.mockResolvedValue(null);
    repo.findResortByName.mockResolvedValue(null);
    repo.createCountry.mockResolvedValue({ id: "c-new" });
    repo.createDestination.mockResolvedValue({ id: "d-new" });
    repo.createResort.mockResolvedValue({ id: "r-new" });
    repo.createAccommodation.mockResolvedValue({ id: "a-new" });
  });

  it("never creates a junk country; warns and asks the AI instead (without the junk value)", async () => {
    infer.mockResolvedValue({ country: "Spain", destination: "Dest", resort: "Resort" });

    const result = await jsonMapperService.mapJsonToIds({ ...HOTEL, country: "Booking" });

    expect(infer).toHaveBeenCalledTimes(1);
    expect(infer.mock.calls[0][0].country).toBeUndefined();
    expect(repo.createCountry).toHaveBeenCalledTimes(1);
    expect(repo.createCountry).toHaveBeenCalledWith("Spain");
    expect(repo.createCountry).not.toHaveBeenCalledWith("Booking");
    expect(result.warnings).toContain('"Booking" is not a recognised country — it was ignored. Choose the country manually.');
    expect(result.warnings).toContain('Created new country: "Spain" (inferred from accommodation)');
  });

  it("truncates a long junk value to 60 chars in the warning", async () => {
    const long = "United States of America. Room type and occupancy arrangements should be confirmed at booking.";
    const result = await jsonMapperService.mapJsonToIds({ ...HOTEL, country: long });
    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(result.warnings).toContain(`"${long.slice(0, 60)}" is not a recognised country — it was ignored. Choose the country manually.`);
    expect(result.warnings).toContain("Cannot create accommodation without country");
    expect(result.accommodationId).toBe("");
  });

  it("drops an unrecognised AI country with a warning and creates nothing", async () => {
    infer.mockResolvedValue({ country: "Times Square", destination: "Dest", resort: "Resort" });

    const result = await jsonMapperService.mapJsonToIds(HOTEL);

    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(repo.createAccommodation).not.toHaveBeenCalled();
    expect(result.warnings).toContain('"Times Square" is not a recognised country — it was ignored. Choose the country manually. (inferred from accommodation)');
    expect(result.warnings).toContain("Cannot create accommodation without country");
  });

  it('matches "United States of America" to an existing "USA" row via lookupNames', async () => {
    repo.findCountryByNames.mockResolvedValue({ id: "c-usa" });

    const result = await jsonMapperService.mapJsonToIds({ ...HOTEL, country: "United States of America" });

    const names = repo.findCountryByNames.mock.calls[0][0] as string[];
    expect(names[0]).toBe("USA");
    expect(names).toContain("United States of America");
    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(result.countryId).toBe("c-usa");
    expect(result.warnings).toContain('Country "United States of America" read as "USA"');
  });

  it('resolves "Canary Islands" to Spain', async () => {
    const result = await jsonMapperService.mapJsonToIds({ ...HOTEL, country: "Canary Islands" });

    expect(infer).not.toHaveBeenCalled();
    expect(repo.createCountry).toHaveBeenCalledWith("Spain");
    expect(result.warnings).toContain('Country "Canary Islands" read as "Spain"');
    expect(result.warnings).toContain('Created new country: "Spain"');
  });

  it("creates a recognised-but-missing country under the canonical name", async () => {
    await jsonMapperService.mapJsonToIds({ ...HOTEL, country: "  türkiye. " });
    expect(repo.createCountry).toHaveBeenCalledWith("Turkey");
  });

  it("creates a shared new country once across concurrent extra accommodations", async () => {
    const result = await jsonMapperService.mapJsonToIds({
      extraAccommodations: [
        { accommodation: "Hotel A", country: "Greece", destination: "D1", resort: "R1" },
        { accommodation: "Hotel B", country: "greece", destination: "D2", resort: "R2" },
      ],
    });
    expect(repo.createCountry).toHaveBeenCalledTimes(1);
    expect(repo.findCountryByNames).toHaveBeenCalledTimes(1);
    expect(result.warnings.filter((w) => w.startsWith("Created new country"))).toEqual(['Created new country: "Greece"']);
  });

  it("dedupes repeated unrecognised-country warnings across line items", async () => {
    const result = await jsonMapperService.mapJsonToIds({
      extraAccommodations: [{ accommodation: "Hotel A", country: "Booking" }, { accommodation: "Hotel B", country: "Booking" }],
    });
    expect(result.warnings.filter((w) => w.includes("not a recognised country"))).toHaveLength(1);
  });

  it("junk scraped country and no AI answer: nothing created, cannot create accommodation", async () => {
    infer.mockResolvedValue(null);
    const result = await jsonMapperService.mapJsonToIds({ ...HOTEL, country: "Results" });
    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(repo.createAccommodation).not.toHaveBeenCalled();
    expect(result.warnings).toContain("Cannot create accommodation without country");
  });

  it("AI answers 'United States' with an existing USA row: matched, inferred tag on warnings", async () => {
    infer.mockResolvedValue({ country: "United States", destination: "Dest", resort: "Resort" });
    repo.findCountryByNames.mockResolvedValue({ id: "c-usa" });
    const result = await jsonMapperService.mapJsonToIds(HOTEL);
    expect(repo.findCountryByNames.mock.calls[0][0][0]).toBe("USA");
    expect(repo.createCountry).not.toHaveBeenCalled();
    expect(result.countryId).toBe("c-usa");
    expect(result.warnings).toContain('Matched existing country: "USA" (inferred from accommodation)');
  });

  it("tags the unrecognised-AI-country warning as inferred", async () => {
    infer.mockResolvedValue({ country: "Times Square", destination: "Dest", resort: "Resort" });
    const result = await jsonMapperService.mapJsonToIds(HOTEL);
    expect(result.warnings).toContain('"Times Square" is not a recognised country — it was ignored. Choose the country manually. (inferred from accommodation)');
  });

  it("passes the canonical country to the AI when the scraped one was recognised", async () => {
    await jsonMapperService.mapJsonToIds({ accommodation: "Some Hotel", country: "Canary Islands" });
    expect(infer.mock.calls[0][0].country).toBe("Spain");
  });

  it("lodge branch retries the destination unscoped when the country-scoped lookup misses", async () => {
    repo.findCountryByNames.mockResolvedValue({ id: "c-es" });
    repo.findDestinationByName.mockImplementation(async (_n: string, countryId?: string) => (countryId ? null : { id: "d-other", country_id: "c-pt" }));
    const result = await jsonMapperService.mapJsonToIds({ isLodgeQuote: true, country: "Spain", destination: "Algarve" });
    expect(repo.findDestinationByName).toHaveBeenNthCalledWith(1, "Algarve", "c-es");
    expect(repo.findDestinationByName).toHaveBeenNthCalledWith(2, "Algarve");
    expect(result.destinationId).toBe("d-other");
    expect(result.warnings.some((w) => w.includes("Destination"))).toBe(false);
    expect(repo.createDestination).not.toHaveBeenCalled();
  });

  it("lodge branch uses the same resolution (alias match, junk ignored, never creates)", async () => {
    repo.findCountryByNames.mockResolvedValue({ id: "c-uk" });
    const ok = await jsonMapperService.mapJsonToIds({ isLodgeQuote: true, country: "England" });
    expect(repo.findCountryByNames.mock.calls[0][0][0]).toBe("United Kingdom");
    expect(ok.countryId).toBe("c-uk");

    repo.findCountryByNames.mockClear();
    const junk = await jsonMapperService.mapJsonToIds({ isLodgeQuote: true, country: "Search" });
    expect(repo.findCountryByNames).not.toHaveBeenCalled();
    expect(junk.countryId).toBe("");
    expect(junk.warnings).toContain('"Search" is not a recognised country — it was ignored. Choose the country manually.');
    expect(repo.createCountry).not.toHaveBeenCalled();
  });
});

describe("mapJsonToIds - tour operator (global catalogue + org link)", () => {
  const ensureLink = tourOperatorLinkService.ensureLinkForOrg as unknown as Mock;
  const isLinked = tourOperatorLinkService.isOperatorLinked as unknown as Mock;
  const findOwn = tourOperatorLinkService.findLinkedOperatorByName as unknown as Mock;

  beforeEach(() => {
    repo.findCatalogueOperatorByName.mockReset();
    repo.createCatalogueOperator.mockReset();
    ensureLink.mockReset();
    isLinked.mockReset();
    findOwn.mockReset();
    findOwn.mockResolvedValue(null);
  });

  it("resolves among the agency's OWN operators first: 'Jet2' picks the linked 'Jet2 Holidays', not the catalogue's 'Jet2 City'", async () => {
    findOwn.mockResolvedValue({ id: "own1", name: "Jet2 Holidays" });
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "cat9", name: "Jet2 City" });
    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "Jet2" }, "org-1", "u1", true);
    expect(result.tourOperatorId).toBe("own1");
    expect(repo.findCatalogueOperatorByName).not.toHaveBeenCalled();
    expect(ensureLink).not.toHaveBeenCalled();
  });

  it("a writer's new link carries the seed commission for a seed operator, NULL otherwise", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "Jet2holidays" });
    ensureLink.mockResolvedValue({ created: true, linkId: "l1" });
    await jsonMapperService.mapJsonToIds({ tourOperator: "Jet2holidays" }, "org-1", "u1", true);
    expect(ensureLink).toHaveBeenLastCalledWith("org-1", "op1", "u1", "12.50");

    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op2", name: "Totally Unknown Tours" });
    await jsonMapperService.mapJsonToIds({ tourOperator: "Totally Unknown Tours" }, "org-1", "u1", true);
    expect(ensureLink).toHaveBeenLastCalledWith("org-1", "op2", "u1", null);
  });

  it("a non-writer never creates a catalogue row or a link: unknown name gives a warning and no id", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue(null);
    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "Brand New Tours" }, "org-1", "u1", false);
    expect(result.tourOperatorId).toBe("");
    expect(result.warnings).toContain("\"Brand New Tours\" isn't in your agency's tour operators. Ask an admin to add it on Tour Operators.");
    expect(repo.createCatalogueOperator).not.toHaveBeenCalled();
    expect(ensureLink).not.toHaveBeenCalled();
  });

  it("with no org (a Deal finder) an existing catalogue operator resolves, an unknown one is left blank with a neutral warning", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "TUI" });
    expect((await jsonMapperService.mapJsonToIds({ tourOperator: "TUI" }, null, "u1", false)).tourOperatorId).toBe("op1");
    expect(isLinked).not.toHaveBeenCalled();

    repo.findCatalogueOperatorByName.mockResolvedValue(null);
    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "Brand New Tours" }, null, "u1", false);
    expect(result.tourOperatorId).toBe("");
    expect(result.warnings).toContain("\"Brand New Tours\" isn't in the tour operator list, so it was left blank.");
    expect(repo.createCatalogueOperator).not.toHaveBeenCalled();
  });

  it("a non-writer gets the id only when the org already has the link", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "TUI" });
    isLinked.mockResolvedValue(true);
    expect((await jsonMapperService.mapJsonToIds({ tourOperator: "TUI" }, "org-1", "u1", false)).tourOperatorId).toBe("op1");

    isLinked.mockResolvedValue(false);
    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "TUI" }, "org-1", "u1", false);
    expect(result.tourOperatorId).toBe("");
    expect(result.warnings).toContain("\"TUI\" isn't in your agency's tour operators. Ask an admin to add it on Tour Operators.");
    expect(ensureLink).not.toHaveBeenCalled();
  });

  it("resolves the name in the catalogue and links it to the org without a warning when the link exists", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "Jet2holidays" });
    ensureLink.mockResolvedValue({ created: false, linkId: "l1" });

    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "Jet2holidays" }, "org-1", "u1", true);

    expect(result.tourOperatorId).toBe("op1");
    expect(repo.createCatalogueOperator).not.toHaveBeenCalled();
    expect(ensureLink).toHaveBeenCalledWith("org-1", "op1", "u1", "12.50");
    expect(result.warnings).toEqual([]);
  });

  it("warns when it had to add the operator to the agency's list", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "Jet2holidays" });
    ensureLink.mockResolvedValue({ created: true, linkId: "l1" });

    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "jet2" }, "org-1", "u1", true);

    expect(result.warnings).toContain('Added "Jet2holidays" to your tour operators');
  });

  it("creates the catalogue row when the name is unknown, then links it", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue(null);
    repo.createCatalogueOperator.mockResolvedValue({ id: "op9", name: "Brand New Tours" });
    ensureLink.mockResolvedValue({ created: true, linkId: "l9" });

    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "Brand New Tours" }, "org-1", "u1", true);

    expect(repo.createCatalogueOperator).toHaveBeenCalledWith("Brand New Tours", "u1");
    expect(result.tourOperatorId).toBe("op9");
    expect(result.warnings).toContain('Created new tour operator: "Brand New Tours"');
    expect(ensureLink).toHaveBeenCalledWith("org-1", "op9", "u1", null);
  });

  it("makes no link when there is no org", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "TUI" });
    const result = await jsonMapperService.mapJsonToIds({ tourOperator: "TUI" }, undefined, undefined, true);
    expect(result.tourOperatorId).toBe("op1");
    expect(ensureLink).not.toHaveBeenCalled();
  });

  it("resolves each distinct name once even when line items repeat it", async () => {
    repo.findCatalogueOperatorByName.mockResolvedValue({ id: "op1", name: "TUI" });
    ensureLink.mockResolvedValue({ created: false, linkId: "l1" });
    await jsonMapperService.mapJsonToIds(
      { tourOperator: "TUI", transfers: [{ tourOperator: "tui" }, { tourOperator: "TUI " }] },
      "org-1",
      "u1",
      true,
    );
    expect(repo.findCatalogueOperatorByName).toHaveBeenCalledTimes(1);
    expect(ensureLink).toHaveBeenCalledTimes(1);
  });
});

// The quote form lists only the lodges of the selected park, so a lodge id
// from one park next to another park's id leaves the Lodge field empty.
describe("mapJsonToIds - park and lodge always agree", () => {
  const LODGE_INPUT = {
    isLodgeQuote: true,
    parkName: "Kittys View Country Lodges",
    lodgeName: "The Paw Pad",
    lodgeCode: "lp16512",
  };

  it("a lodge found by code brings its own park: no park lookup, no duplicate park", async () => {
    repo.findLodgeByCode.mockResolvedValue({ id: "lodge-paw", park_id: "park-kittys-saved" });

    const result = await jsonMapperService.mapJsonToIds(LODGE_INPUT);

    expect(result.lodgeId).toBe("lodge-paw");
    expect(result.parkId).toBe("park-kittys-saved");
    expect(repo.findParkByName).not.toHaveBeenCalled();
    expect(repo.createPark).not.toHaveBeenCalled();
    expect(repo.createLodge).not.toHaveBeenCalled();
  });

  it("a code-matched lodge with no park falls back to the park name", async () => {
    repo.findLodgeByCode.mockResolvedValue({ id: "lodge-paw", park_id: null });
    repo.findParkByName.mockResolvedValue({ id: "park-by-name" });

    const result = await jsonMapperService.mapJsonToIds(LODGE_INPUT);

    expect(result.lodgeId).toBe("lodge-paw");
    expect(result.parkId).toBe("park-by-name");
  });

  it("a same-named lodge in ANOTHER park is not used: a new lodge is created in the resolved park", async () => {
    repo.findLodgeByCode.mockResolvedValue(null);
    repo.findParkByName.mockResolvedValue({ id: "park-a" });
    repo.findLodgeByName.mockResolvedValue({ id: "lodge-other", park_id: "park-b" });
    repo.createLodge.mockResolvedValue({ id: "lodge-new" });

    const result = await jsonMapperService.mapJsonToIds(LODGE_INPUT);

    expect(repo.createLodge).toHaveBeenCalledWith("park-a", "lp16512", "The Paw Pad");
    expect(result.lodgeId).toBe("lodge-new");
    expect(result.parkId).toBe("park-a");
  });

  it("a name match inside the resolved park is reused", async () => {
    repo.findLodgeByCode.mockResolvedValue(null);
    repo.findParkByName.mockResolvedValue({ id: "park-a" });
    repo.findLodgeByName.mockResolvedValue({ id: "lodge-same", park_id: "park-a" });

    const result = await jsonMapperService.mapJsonToIds(LODGE_INPUT);

    expect(result.lodgeId).toBe("lodge-same");
    expect(result.parkId).toBe("park-a");
    expect(repo.createLodge).not.toHaveBeenCalled();
  });

  it("an unknown park and lodge are both created, as before", async () => {
    repo.findLodgeByCode.mockResolvedValue(null);
    repo.findParkByName.mockResolvedValue(null);
    repo.findLodgeByName.mockResolvedValue(null);
    repo.createPark.mockResolvedValue({ id: "park-new" });
    repo.createLodge.mockResolvedValue({ id: "lodge-new" });

    const result = await jsonMapperService.mapJsonToIds(LODGE_INPUT);

    expect(repo.createPark).toHaveBeenCalledWith("Kittys View Country Lodges", undefined);
    expect(repo.createLodge).toHaveBeenCalledWith("park-new", "lp16512", "The Paw Pad");
    expect(result.parkId).toBe("park-new");
    expect(result.lodgeId).toBe("lodge-new");
  });
});

describe("mapJsonToIds — catalogue history for auto-created rows", () => {
  const LODGE_INPUT = {
    isLodgeQuote: true,
    parkName: "Kittys View Country Lodges",
    lodgeName: "The Paw Pad",
    lodgeCode: "lp16512",
  };

  it("records a create (with the caller as actor) for a created park and lodge, and none for reused rows", async () => {
    repo.findLodgeByCode.mockResolvedValue(null);
    repo.findParkByName.mockResolvedValue(null);
    repo.findLodgeByName.mockResolvedValue(null);
    repo.createPark.mockResolvedValue({ id: "park-new" });
    repo.createLodge.mockResolvedValue({ id: "lodge-new" });
    recordMock.mockClear();

    await jsonMapperService.mapJsonToIds(LODGE_INPUT, "org-1", "user-1");

    expect(recordMock).toHaveBeenCalledWith("parks", ["park-new"], { userId: "user-1", orgId: "org-1" });
    expect(recordMock).toHaveBeenCalledWith("lodges", ["lodge-new"], { userId: "user-1", orgId: "org-1" });
    expect(recordMock).toHaveBeenCalledTimes(2);
  });

  it("records nothing when every row already exists", async () => {
    repo.findAccommodationByName.mockResolvedValue({ id: "acc-1" });
    repo.getHierarchyFromAccommodation.mockResolvedValue({ resort_id: "r", destination_id: "d", country_id: "c" });
    recordMock.mockClear();
    await jsonMapperService.mapJsonToIds(CALA_NOVA_INPUT, "org-1", "user-1");
    expect(recordMock).not.toHaveBeenCalled();
  });
});
