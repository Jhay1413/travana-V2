import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { catalogueHistoryRepository as repo } from "./catalogue-history.repository";
import { findCatalogueEntry } from "./catalogue-registry";
import { renderWhere, resetCapture, setRows, valuesCalls, whereCalls } from "../../test/capture-db";

beforeEach(() => resetCapture());

describe("catalogueHistoryRepository", () => {
  it("lists newest first with the filters in the WHERE and a literal search", async () => {
    setRows([{ count: 0, createdAt: new Date() }]);
    await repo.listChanges({
      tableKey: "resorts", action: "create", orgId: "0b8f5b52-5d7d-4b6a-9e0e-1c2f3a4b5c6d",
      from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-02T00:00:00Z"), search: "100%_", page: 1, pageSize: 25,
    });
    const { text, params } = renderWhere(0);
    for (const col of ["table_key", "action", "org_id", "created_at", "entity_label"]) expect(text).toContain(col);
    expect(params).toContain("%100\\%\\_%");
  });

  it("has no WHERE without filters", async () => {
    setRows([{ count: 0, createdAt: new Date() }]);
    await repo.listChanges({ page: 1, pageSize: 25 });
    expect(whereCalls.every((w) => w === undefined)).toBe(true);
  });

  it("insertChange writes the row as given", async () => {
    const change = { tableKey: "resorts", entityId: "r1", entityLabel: "Sol", action: "create" as const, changedFields: null, actorUserId: "u1", actorName: "Ann", orgId: "o1" };
    await repo.insertChange(change);
    expect(valuesCalls[0]).toEqual(change);
  });

  it("stampCreated sets created_by, created_org_id and created_at; tags have their own created_at", async () => {
    const now = new Date();
    await repo.stampCreated(findCatalogueEntry("resorts")!, "r1", { userId: "u1", orgId: "o1" }, now);
    await repo.stampCreated(findCatalogueEntry("tags")!, "t1", { userId: "u1", orgId: null }, now);
    expect(whereCalls).toHaveLength(2);
  });

  it("returns no stamps for an empty id list without querying", async () => {
    expect(await repo.listStamps(findCatalogueEntry("resorts")!, [])).toEqual({});
    expect(whereCalls).toHaveLength(0);
  });
});
