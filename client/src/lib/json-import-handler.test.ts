import { beforeEach, describe, expect, it, vi } from "vitest";

// The cruise import path resolved every catalog value EXCEPT the quote's tour
// operator, so an imported cruise landed with an empty operator dropdown. It
// went unnoticed while most cruise pages failed cruise detection and fell
// through to the scraper path, which does set it.
const mapToIds = vi.fn();
vi.mock("@/features/json-mapper/api/json-mapper.api", () => ({
  jsonMapperApi: { mapToIds: (...args: unknown[]) => mapToIds(...args) },
}));
vi.mock("@/lib/scraper-json-parser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/scraper-json-parser")>()),
  mapScraperJsonToFormFields: () => ({ fields: {} }),
}));

const { handleJsonData } = await import("./json-import-handler");

function makeDeps() {
  const values: Record<string, unknown> = {};
  return {
    values,
    deps: {
      form: { setValue: (k: string, v: unknown) => { values[k] = v; } },
      packageTypesData: [{ id: "pkg-cruise", name: "Cruise Package" }],
      queryClient: { invalidateQueries: vi.fn(), setQueryData: vi.fn(), getQueryData: vi.fn() },
      toast: vi.fn(),
      lookupKeys: {},
      airportsData: [],
    } as never,
  };
}

describe("cruise import: tour operator", () => {
  beforeEach(() => {
    mapToIds.mockReset();
    mapToIds.mockResolvedValue({ tourOperatorId: "op-1", cruiseLineId: "cl-1", shipId: "sh-1", warnings: [] });
  });

  const cruise = {
    cruise_line: "Cunard",
    ship_name: "Queen Elizabeth",
    cruise_date: "2027-10-29",
    tour_operator: "Cunard",
    quote_title: "Spain and Eastern Caribbean",
  };

  it("sends the operator to the mapper and sets the resolved id", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData(cruise, deps);
    expect(mapToIds).toHaveBeenCalledWith(expect.objectContaining({ tourOperator: "Cunard" }));
    expect(values.tourOperatorId).toBe("op-1");
  });

  it("falls back to the cruise line when the scrape named no operator", async () => {
    const { values, deps } = makeDeps();
    const { tour_operator, ...noOperator } = cruise;
    await handleJsonData(noOperator, deps);
    // On a cruise line's own site the operator IS the line.
    expect(mapToIds).toHaveBeenCalledWith(expect.objectContaining({ tourOperator: "Cunard" }));
    expect(values.tourOperatorId).toBe("op-1");
  });

  it("leaves the operator alone when the mapper resolved none", async () => {
    const { values, deps } = makeDeps();
    mapToIds.mockResolvedValue({ tourOperatorId: "", warnings: [] });
    await handleJsonData(cruise, deps);
    expect(values.tourOperatorId).toBeUndefined();
  });
});

// The package type decides whether the cruise section renders at all. Resolving
// it used to fail silently whenever the lookup snapshot was empty, and the
// form's "default to Package Holiday" effect then stamped a cruise as a package
// holiday with nothing said.
describe("cruise import: package type", () => {
  beforeEach(() => {
    mapToIds.mockReset();
    mapToIds.mockResolvedValue({ tourOperatorId: "op-1", warnings: [] });
  });

  const cruise = { cruise_line: "Cunard", ship_name: "Queen Elizabeth", cruise_date: "2027-10-29" };

  it("sets Cruise Package from the lookup snapshot", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData(cruise, deps);
    expect(values.packageType).toBe("pkg-cruise");
  });

  it("falls back to the live query cache when the snapshot is empty", async () => {
    const { values, deps } = makeDeps();
    (deps as any).packageTypesData = undefined;
    (deps as any).queryClient.getQueryData = (key: readonly unknown[]) =>
      JSON.stringify(key) === JSON.stringify(["lookup", "package-types"])
        ? [{ id: "pkg-cruise", name: "Cruise Package" }]
        : undefined;
    await handleJsonData(cruise, deps);
    expect(values.packageType).toBe("pkg-cruise");
  });

  it("says so instead of silently leaving a cruise as a package holiday", async () => {
    const { values, deps } = makeDeps();
    (deps as any).packageTypesData = undefined;
    (deps as any).queryClient.getQueryData = () => undefined;
    await handleJsonData(cruise, deps);
    expect(values.packageType).toBeUndefined();
    expect((deps as any).toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Package type not set", variant: "destructive" }),
    );
  });
});

// Fly-cruise: the scraper emits flights as a LIST of legs. The cruise importer only
// read an { outbound, inbound } object, so a list (what the server really sends)
// filled no flight field at all. Cruise-only deals must still get none.
describe("cruise import: flights", () => {
  beforeEach(() => {
    mapToIds.mockReset();
    mapToIds.mockResolvedValue({
      tourOperatorId: "op-1",
      outboundDepartAirportId: "a-ncl",
      outboundArriveAirportId: "a-tfs",
      inboundDepartAirportId: "a-tfs",
      inboundArriveAirportId: "a-ncl",
      warnings: [],
    });
  });

  const leg = (type: string, from: [string, string], to: [string, string], dep: string, arr: string) => ({
    flight_number: "",
    flight_type: type,
    departing_airport: from[1],
    departing_airport_name: from[0],
    departure_date_time: dep,
    arrival_airport: to[1],
    arrival_airport_name: to[0],
    arrival_date_time: arr,
  });
  const NCL: [string, string] = ["Newcastle", "NCL"];
  const TFS: [string, string] = ["Tenerife South", "TFS"];
  const flyCruise = {
    cruise_line: "Marella Cruises",
    ship_name: "Marella Discovery 2",
    cruise_date: "2027-01-01",
    tour_operator: "TUI",
    flights: [
      leg("outbound", NCL, TFS, "2027-01-01T14:45", "2027-01-01T19:30"),
      leg("return", TFS, NCL, "2027-01-15T20:05", "2027-01-16T00:40"),
    ],
  };

  it("fills the outbound and return flight fields from a list of legs", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData(flyCruise, deps);
    expect(values).toMatchObject({
      outboundDepartDate: "2027-01-01",
      outboundDepartTime: "14:45",
      outboundArriveDate: "2027-01-01",
      outboundArriveTime: "19:30",
      inboundDepartDate: "2027-01-15",
      inboundDepartTime: "20:05",
      inboundArriveDate: "2027-01-16",
      inboundArriveTime: "00:40",
    });
    expect(values.outboundConnectingLegs).toEqual([]);
    expect(values.inboundConnectingLegs).toEqual([]);
  });

  it("sends the airports to the mapper and sets the resolved ids", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData(flyCruise, deps);
    expect(mapToIds).toHaveBeenCalledWith(
      expect.objectContaining({
        outboundDepartAirport: "NCL",
        outboundDepartAirportName: "Newcastle",
        outboundArriveAirport: "TFS",
        outboundArriveAirportName: "Tenerife South",
        inboundDepartAirport: "TFS",
        inboundArriveAirport: "NCL",
      }),
    );
    expect(values).toMatchObject({
      outboundDepartAirportId: "a-ncl",
      outboundArriveAirportId: "a-tfs",
      inboundDepartAirportId: "a-tfs",
      inboundArriveAirportId: "a-ncl",
    });
  });

  it("keeps extra legs as connecting legs", async () => {
    const { values, deps } = makeDeps();
    const extra = leg("outbound", TFS, ["La Palma", "SPC"], "2027-01-01T21:00", "2027-01-01T22:00");
    await handleJsonData({ ...flyCruise, flights: [flyCruise.flights[0], extra, flyCruise.flights[1]] }, deps);
    expect(values.outboundConnectingLegs).toEqual([expect.objectContaining({ departAirport: "TFS", arriveAirport: "SPC", departTime: "21:00" })]);
  });

  it("still reads the { outbound, inbound } object shape", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData(
      { cruise_line: "Cunard", ship_name: "Queen Elizabeth", flights: { outbound: { departDate: "2027-10-29", departTime: "10:00" } } },
      deps,
    );
    expect(values.outboundDepartDate).toBe("2027-10-29");
    expect(values.outboundDepartTime).toBe("10:00");
  });

  it("sets no flight field for a cruise-only deal, even when legs are present", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData({ ...flyCruise, cruise_only: true }, deps);
    expect(values.outboundDepartDate).toBeUndefined();
    expect(values.outboundConnectingLegs).toBeUndefined();
    expect(mapToIds).toHaveBeenCalledWith(expect.objectContaining({ outboundDepartAirport: undefined }));
  });

  it("sets no flight field for a cruise with an empty flights list", async () => {
    const { values, deps } = makeDeps();
    await handleJsonData({ ...flyCruise, flights: [] }, deps);
    expect(values.outboundDepartDate).toBeUndefined();
    expect(values.outboundConnectingLegs).toBeUndefined();
  });
});
