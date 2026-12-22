import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { catalogueHistoryRepository as repo } from "./catalogue-history.repository";
import { findCatalogueEntry } from "./catalogue-registry";
import { diffEditableFields } from "./catalogue-history.service";
import { resetCapture, setRows } from "../../test/capture-db";

beforeEach(() => resetCapture());

// The capture db answers every select with the same rows, so the "row" and its link rows are the same objects here:
// what matters is that the link id lists are attached, sorted, and make a links-only edit visible in the diff.

describe("catalogue history snapshots include the link id lists", () => {
  it("destinations carry airport_ids, sorted", async () => {
    setRows([{ v: "b", id: "d1" }, { v: "a", id: "d1" }]);
    const row = await repo.findRow(findCatalogueEntry("destinations")!, "d1");
    expect(row).toMatchObject({ airport_ids: ["a", "b"] });
  });

  it("accommodations carry board_basis_ids and room_type_ids", async () => {
    setRows([{ v: "z", id: "h1" }, { v: "y", id: "h1" }]);
    const row = await repo.findRow(findCatalogueEntry("accommodation-list")!, "h1");
    expect(row).toMatchObject({ board_basis_ids: ["y", "z"], room_type_ids: ["y", "z"] });
  });

  it("other tables are unchanged", async () => {
    setRows([{ id: "c1", country_name: "Spain" }]);
    const row = await repo.findRow(findCatalogueEntry("countries")!, "c1");
    expect(row).toEqual({ id: "c1", country_name: "Spain" });
  });

  it("returns null when the row is missing", async () => {
    setRows([]);
    expect(await repo.findRow(findCatalogueEntry("destinations")!, "nope")).toBeNull();
  });

  it("an airports-only change shows up as an edit", () => {
    const changed = diffEditableFields({ id: "d", name: "A", airport_ids: ["a"] }, { id: "d", name: "A", airport_ids: ["a", "b"] });
    expect(changed).toEqual({ airport_ids: { from: ["a"], to: ["a", "b"] } });
    expect(diffEditableFields({ id: "d", airport_ids: ["a"] }, { id: "d", airport_ids: ["a"] })).toEqual({});
  });
});
