import { describe, expect, it, vi } from "vitest";
import { acceptChoice } from "./isell-import.catalogue-ai";
import { proposeCatalogue, proposeHotels, roomTypeKey, type CatalogueReads } from "./isell-import.catalogue";
import type { LocationChooser } from "./isell-import.catalogue-ai";

const COUNTRIES = [{ id: "c-1", name: "Testland" }, { id: "c-2", name: "Otherland" }];
const DESTINATIONS = [{ id: "d-1", name: "Test Region" }, { id: "d-2", name: "Other Region" }];

function reads(over: Partial<CatalogueReads> = {}): CatalogueReads {
  return {
    resortsByName: vi.fn(async () => []),
    countries: vi.fn(async () => COUNTRIES),
    destinations: vi.fn(async () => DESTINATIONS),
    resortIdUnderDestination: vi.fn(async () => null),
    hotelIdUnderResort: vi.fn(async () => null),
    roomTypeIdByName: vi.fn(async () => null),
    ...over,
  };
}
function chooser(country: string | null, destination: string | null): LocationChooser & { chooseCountry: ReturnType<typeof vi.fn>; chooseDestination: ReturnType<typeof vi.fn> } {
  return { chooseCountry: vi.fn(async () => country), chooseDestination: vi.fn(async () => destination) };
}
const CTX = { orgId: "org-1", userId: "u1" };
const REQ = { key: "primary", hotelName: "Hotel Test Sol (adults only)", resort: "Test Bay", address: "1 Test Street, Test Bay" };

describe("acceptChoice (the AI may only answer with an id from the list)", () => {
  it("accepts an id in the list", () => expect(acceptChoice({ id: "c-1" }, COUNTRIES)).toBe("c-1"));
  it("refuses an id outside the list, a name, null, and any other shape", () => {
    for (const raw of [{ id: "c-99" }, { id: "Testland" }, { id: null }, {}, "c-1", null, { id: 5 }]) expect(acceptChoice(raw, COUNTRIES), JSON.stringify(raw)).toBeNull();
  });
});

describe("proposeHotels", () => {
  it("a resort with exactly that name gives its destination and country WITHOUT the AI, and the hotel is proposed under it", async () => {
    const ai = chooser("c-2", "d-2");
    const out = await proposeHotels([REQ], reads({ resortsByName: vi.fn(async () => [{ id: "r-9", destinationId: "d-1", countryId: "c-1" }]) }), ai, CTX);
    expect(ai.chooseCountry).not.toHaveBeenCalled();
    expect(out.byKey.primary).toEqual({ kind: "pending", hotelToken: "h1", resortId: "r-9", resortToken: null, destinationId: "d-1", countryId: "c-1", byAi: false });
    expect(out.pending).toEqual([{ token: "h1", kind: "hotel", name: "Hotel Test Sol (adults only)", destinationId: "d-1", countryId: "c-1", resortId: "r-9", resortToken: null }]);
  });

  it("an existing hotel of that name under the resort is used, nothing is proposed", async () => {
    const out = await proposeHotels([REQ], reads({ resortsByName: vi.fn(async () => [{ id: "r-9", destinationId: "d-1", countryId: "c-1" }]), hotelIdUnderResort: vi.fn(async () => "acc-9") }), chooser(null, null), CTX);
    expect(out.byKey.primary).toMatchObject({ kind: "existing", hotelId: "acc-9", resortId: "r-9" });
    expect(out.pending).toEqual([]);
  });

  it("no such resort: the AI chooses a country, then a destination of it, from the existing lists; the resort and hotel are proposed", async () => {
    const ai = chooser("c-1", "d-1");
    const r = reads();
    const out = await proposeHotels([REQ], r, ai, CTX);
    expect(ai.chooseCountry).toHaveBeenCalledWith({ resort: "Test Bay", hotelName: "Hotel Test Sol (adults only)", address: "1 Test Street, Test Bay" }, COUNTRIES, CTX);
    expect(r.destinations).toHaveBeenCalledWith("c-1");
    expect(ai.chooseDestination).toHaveBeenCalledWith(expect.anything(), DESTINATIONS, CTX);
    expect(out.byKey.primary).toMatchObject({ kind: "pending", resortToken: "r1", hotelToken: "h1", destinationId: "d-1", countryId: "c-1", byAi: true });
    expect(out.pending.map((e) => [e.token, e.kind, e.name])).toEqual([["r1", "resort", "Test Bay"], ["h1", "hotel", "Hotel Test Sol (adults only)"]]);
  });

  it("an existing resort of that name under the AI's destination is reused (no new resort)", async () => {
    const out = await proposeHotels([REQ], reads({ resortIdUnderDestination: vi.fn(async () => "r-5") }), chooser("c-1", "d-1"), CTX);
    expect(out.pending.map((e) => e.kind)).toEqual(["hotel"]);
    expect(out.byKey.primary).toMatchObject({ resortId: "r-5", resortToken: null, byAi: true });
  });

  it("an id the AI made up (not in the list) is refused: nothing is proposed, the staff pick", async () => {
    const out = await proposeHotels([REQ], reads(), chooser("c-99", "d-1"), CTX);
    expect(out).toEqual({ byKey: {}, roomTypes: {}, pending: [] });
    const out2 = await proposeHotels([REQ], reads(), chooser("c-1", "d-99"), CTX);
    expect(out2.pending).toEqual([]);
  });

  it("no answer from the AI, or no resort text: nothing is proposed", async () => {
    expect((await proposeHotels([REQ], reads(), chooser(null, null), CTX)).pending).toEqual([]);
    expect((await proposeHotels([{ ...REQ, resort: null }], reads(), chooser("c-1", "d-1"), CTX)).pending).toEqual([]);
  });

  it("two hotels in the same new resort share one proposed resort", async () => {
    const out = await proposeHotels([REQ, { ...REQ, key: "row:0", hotelName: "Hotel Test Two" }], reads(), chooser("c-1", "d-1"), CTX);
    expect(out.pending.filter((e) => e.kind === "resort")).toHaveLength(1);
    expect(out.pending.filter((e) => e.kind === "hotel").map((e) => e.name)).toEqual(["Hotel Test Sol (adults only)", "Hotel Test Two"]);
  });

  it("several resorts with that name are ambiguous: the AI decides, never the first", async () => {
    const ai = chooser("c-1", "d-1");
    await proposeHotels([REQ], reads({ resortsByName: vi.fn(async () => [{ id: "a", destinationId: "d-1", countryId: "c-1" }, { id: "b", destinationId: "d-2", countryId: "c-2" }]) }), ai, CTX);
    expect(ai.chooseCountry).toHaveBeenCalled();
  });

  it("never sends passenger data: the AI is given only the resort, hotel name and address", async () => {
    const ai = chooser("c-1", "d-1");
    await proposeHotels([REQ], reads(), ai, CTX);
    expect(Object.keys(ai.chooseCountry.mock.calls[0][0]).sort()).toEqual(["address", "hotelName", "resort"]);
  });
});

describe("proposeCatalogue (room types)", () => {
  it("matches a room type to the list (case and spacing ignored) and proposes a new one when it is not there", async () => {
    const r = reads({ roomTypeIdByName: vi.fn(async (n: string) => (n === "Double or Twin Standard" ? "room-1" : null)) });
    const out = await proposeCatalogue([], ["Double or  Twin Standard", "Test Suite"], r, chooser(null, null), CTX);
    expect(out.roomTypes[roomTypeKey("Double or Twin Standard")]).toEqual({ id: "room-1" });
    expect(out.roomTypes[roomTypeKey("Test Suite")]).toEqual({ token: "t1" });
    expect(out.pending).toEqual([{ token: "t1", kind: "roomType", name: "Test Suite" }]);
  });
  it("asks once per distinct name", async () => {
    const r = reads();
    await proposeCatalogue([], ["Test Suite", "test  suite"], r, chooser(null, null), CTX);
    expect(r.roomTypeIdByName).toHaveBeenCalledTimes(1);
  });
});
