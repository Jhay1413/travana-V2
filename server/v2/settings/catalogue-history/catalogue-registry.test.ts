import { describe, it, expect } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { CATALOGUE_ENTRIES, findCatalogueEntry, resolveCatalogueTarget } from "./catalogue-registry";

describe("resolveCatalogueTarget", () => {
  it("maps a quick-add POST to a create", () => {
    expect(resolveCatalogueTarget("POST", "/accommodations")?.action).toBe("create");
    expect(resolveCatalogueTarget("POST", "/accommodations/")?.entry.slug).toBe("accommodation-list");
  });
  it("maps PATCH, PUT and DELETE with an id", () => {
    expect(resolveCatalogueTarget("PATCH", "/resorts/abc")).toMatchObject({ action: "update", entityId: "abc" });
    expect(resolveCatalogueTarget("PUT", "/resorts/abc")).toMatchObject({ action: "update" });
    expect(resolveCatalogueTarget("DELETE", "/cruise/ships/xyz")).toMatchObject({ action: "delete", entityId: "xyz" });
    expect(resolveCatalogueTarget("DELETE", "/cruise/ships/xyz")?.entry.slug).toBe("cruise-ships");
  });
  it("ignores reads, tour operators, the changes endpoint and sub-resources", () => {
    expect(resolveCatalogueTarget("GET", "/resorts")).toBeNull();
    expect(resolveCatalogueTarget("POST", "/tour-operators")).toBeNull();
    expect(resolveCatalogueTarget("POST", "/changes")).toBeNull();
    expect(resolveCatalogueTarget("POST", "/tour-operators/abc/logo")).toBeNull();
    expect(resolveCatalogueTarget("PATCH", "/resorts/abc/extra")).toBeNull();
    expect(resolveCatalogueTarget("PATCH", "/resorts")).toBeNull();
  });
  it("maps the airports router path used by the quick-add", () => {
    expect(resolveCatalogueTarget("POST", "/airports/")?.entry.slug).toBe("airports");
  });
});

describe("CATALOGUE_ENTRIES", () => {
  it("has unique slugs and every label column and audit column exists on its table", () => {
    expect(new Set(CATALOGUE_ENTRIES.map((e) => e.slug)).size).toBe(CATALOGUE_ENTRIES.length);
    for (const e of CATALOGUE_ENTRIES) {
      const cols = Object.keys(getTableColumns(e.table));
      for (const key of [e.labelKey, "id", "created_by", "created_org_id", "updated_at", "updated_by"]) {
        expect(cols, `${e.slug} has ${key}`).toContain(key);
      }
      expect(cols, `${e.slug} created-at`).toContain(e.createdAtKey);
    }
  });
  it("finds an entry by slug", () => {
    expect(findCatalogueEntry("lodges")?.label).toBe("Lodges");
    expect(findCatalogueEntry("nope")).toBeUndefined();
  });
});
