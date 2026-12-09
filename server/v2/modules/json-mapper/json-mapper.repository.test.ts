import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { jsonMapperRepository } from "./json-mapper.repository";

// The regression under test: name lookups must try an EXACT (case-insensitive)
// match before any contains-match, and accommodations must never contains-match
// globally — that's how importing "Cala Nova" once resolved to the unrelated
// "Fiesta Cala Nova Hotel" (a different hotel, in a different resort).

vi.mock("../../config/database", () => ({ db: { select: vi.fn() } }));

const dialect = new PgDialect();

// Each db.select().from().where().limit() call records its WHERE clause and
// pops the next primed result. Serializing the clause through the pg dialect
// exposes the bound params — i.e. the actual ILIKE patterns sent to Postgres.
let whereClauses: SQL[];
let primedResults: unknown[][];

function primeDb(results: unknown[][]) {
  whereClauses = [];
  primedResults = results;
  (db.select as Mock).mockImplementation(() => ({
    from: () => ({
      where: (clause: SQL) => {
        whereClauses.push(clause);
        const limit = async () => primedResults.shift() ?? [];
        return { limit, orderBy: () => ({ limit, then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => limit().then(res, rej) }) };
      },
    }),
  }));
}

const paramsOf = (clause: SQL) => dialect.sqlToQuery(clause).params;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("findAccommodationByName", () => {
  it("queries an exact pattern (no wildcards) first", async () => {
    primeDb([[{ id: "a1", name: "Cala Nova" }]]);
    const row = await jsonMapperRepository.findAccommodationByName("Cala Nova");
    expect(row).toEqual({ id: "a1", name: "Cala Nova" });
    expect(whereClauses).toHaveLength(1);
    expect(paramsOf(whereClauses[0])).toEqual(["Cala Nova"]);
  });

  it("does NOT fall back to a global contains-match (the Fiesta Cala Nova bug)", async () => {
    // Catalog only has "Fiesta Cala Nova Hotel" — exact match misses. The old
    // %Cala Nova% fallback would have adopted it; now the lookup must stop.
    primeDb([[]]);
    const row = await jsonMapperRepository.findAccommodationByName("Cala Nova");
    expect(row).toBeNull();
    expect(whereClauses).toHaveLength(1); // exact attempt only, no second query
  });

  it("contains-falls-back only when scoped to a resort", async () => {
    primeDb([[], [{ id: "a2", name: "Cala Nova Apartments" }]]);
    const row = await jsonMapperRepository.findAccommodationByName("Cala Nova", "resort-1");
    expect(row).toEqual({ id: "a2", name: "Cala Nova Apartments" });
    expect(whereClauses).toHaveLength(2);
    expect(paramsOf(whereClauses[0])).toEqual(["Cala Nova", "resort-1"]);
    expect(paramsOf(whereClauses[1])).toEqual(["%Cala Nova%", "resort-1"]);
  });
});

describe("findCountryByNames", () => {
  it("is exact-only: binds lower-cased candidates with no wildcards", async () => {
    primeDb([[]]);
    const row = await jsonMapperRepository.findCountryByNames(["Oman"]);
    expect(row).toBeNull();
    expect(whereClauses).toHaveLength(1);
    expect(paramsOf(whereClauses[0])).toEqual(["oman"]);
  });

  it("generates an exact comparison: IN on lower(trim(...)), no ILIKE, no wildcard", async () => {
    primeDb([[]]);
    await jsonMapperRepository.findCountryByNames(["USA", "United States"]);
    const { sql: text, params } = dialect.sqlToQuery(whereClauses[0]);
    expect(text.toLowerCase()).not.toContain("ilike");
    expect(text.toLowerCase()).not.toContain(" like ");
    expect(text.toLowerCase()).toContain("lower(trim(");
    expect(text.toLowerCase()).toContain(" in (");
    expect(params.some((p) => typeof p === "string" && p.includes("%"))).toBe(false);
  });

  it("returns the first row in candidate priority order, not DB order", async () => {
    primeDb([[{ id: "c-alias", country_name: "United States" }, { id: "c-canon", country_name: "USA" }]]);
    const row = await jsonMapperRepository.findCountryByNames(["USA", "United States"]);
    expect(row).toEqual({ id: "c-canon", country_name: "USA" });
    expect(paramsOf(whereClauses[0])).toEqual(["usa", "united states"]);
  });

  it("falls back to an alias row when the canonical name has none", async () => {
    primeDb([[{ id: "c-alias", country_name: "United States" }]]);
    const row = await jsonMapperRepository.findCountryByNames(["USA", "United States"]);
    expect(row).toEqual({ id: "c-alias", country_name: "United States" });
  });

  it("does not query for empty input", async () => {
    primeDb([]);
    expect(await jsonMapperRepository.findCountryByNames(["", "  "])).toBeNull();
    expect(whereClauses).toHaveLength(0);
  });
});

describe("exact-first ordering for the other name lookups", () => {
  it("findCatalogueOperatorByName tries exact, then contains (global, no org filter)", async () => {
    primeDb([[], [{ id: "t1", name: "Jet2holidays" }]]);
    const row = await jsonMapperRepository.findCatalogueOperatorByName("Jet2");
    expect(row).toEqual({ id: "t1", name: "Jet2holidays" });
    expect(paramsOf(whereClauses[0])).toEqual(["Jet2"]);
    expect(paramsOf(whereClauses[1])).toEqual(["%Jet2%"]);
  });

  it("findCatalogueOperatorByName accepts a contains match only when it is unique", async () => {
    primeDb([[], [{ id: "t1", name: "Jet2 City" }, { id: "t2", name: "Jet2 Holidays" }]]);
    expect(await jsonMapperRepository.findCatalogueOperatorByName("Jet2")).toBeNull();
    primeDb([[], [{ id: "t1", name: "Jet2 Holidays" }]]);
    expect(await jsonMapperRepository.findCatalogueOperatorByName("Jet2")).toEqual({ id: "t1", name: "Jet2 Holidays" });
  });

  it("an exact destination hit wins without running the contains query", async () => {
    primeDb([[{ id: "d1", name: "Gran Canaria" }]]);
    const row = await jsonMapperRepository.findDestinationByName("Gran Canaria", "country-1");
    expect(row).toEqual({ id: "d1", name: "Gran Canaria" });
    expect(whereClauses).toHaveLength(1);
    expect(paramsOf(whereClauses[0])).toEqual(["Gran Canaria", "country-1"]);
  });

  it("escapes ILIKE wildcard characters in names", async () => {
    primeDb([[], []]);
    await jsonMapperRepository.findRoomTypeByName("100%_Suite");
    expect(paramsOf(whereClauses[0])).toEqual(["100\\%\\_Suite"]);
    expect(paramsOf(whereClauses[1])).toEqual(["%100\\%\\_Suite%"]);
  });
});
