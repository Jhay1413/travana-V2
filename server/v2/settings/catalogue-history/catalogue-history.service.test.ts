import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./catalogue-history.repository", () => ({
  catalogueHistoryRepository: {
    findRow: vi.fn(),
    stampCreated: vi.fn(),
    stampUpdated: vi.fn(),
    findUserName: vi.fn(),
    insertChange: vi.fn(),
    listChanges: vi.fn(),
    listStamps: vi.fn(),
  },
}));

import { catalogueHistoryRepository as repo } from "./catalogue-history.repository";
import { catalogueHistoryService as service, diffEditableFields } from "./catalogue-history.service";

const actor = { userId: "u1", orgId: "org1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.findUserName).mockResolvedValue("Ann Agent");
});

describe("diffEditableFields", () => {
  it("lists only editable fields that really changed", () => {
    const before = { id: "1", name: "Old", description: null, updated_at: null, updated_by: null };
    const after = { id: "1", name: "New", description: null, updated_at: new Date(), updated_by: "u2" };
    expect(diffEditableFields(before, after)).toEqual({ name: { from: "Old", to: "New" } });
  });
  it("treats null and undefined alike and compares by value", () => {
    expect(diffEditableFields({ a: undefined, b: { x: 1 } }, { a: null, b: { x: 1 } })).toEqual({});
  });
});

describe("recordChange", () => {
  it("stamps a create and writes one history line", async () => {
    vi.mocked(repo.findRow).mockResolvedValue({ id: "r1", name: "Hotel Sol" });
    await service.recordChange({ slug: "accommodation-list", action: "create", entityId: "r1", before: null, actor });
    expect(repo.stampCreated).toHaveBeenCalledWith(expect.objectContaining({ slug: "accommodation-list" }), "r1", actor, expect.any(Date));
    expect(repo.insertChange).toHaveBeenCalledWith({
      tableKey: "accommodation-list", entityId: "r1", entityLabel: "Hotel Sol", action: "create",
      changedFields: null, actorUserId: "u1", actorName: "Ann Agent", orgId: "org1",
    });
  });

  it("records the diff of an edit and stamps updated_*", async () => {
    vi.mocked(repo.findRow).mockResolvedValue({ id: "r1", name: "Hotel Luna", description: "x" });
    await service.recordChange({
      slug: "accommodation-list", action: "update", entityId: "r1",
      before: { id: "r1", name: "Hotel Sol", description: "x" }, actor: { userId: "p1", orgId: null },
    });
    expect(repo.stampUpdated).toHaveBeenCalledOnce();
    expect(repo.insertChange).toHaveBeenCalledWith(expect.objectContaining({
      action: "update", entityLabel: "Hotel Luna", changedFields: { name: { from: "Hotel Sol", to: "Hotel Luna" } }, orgId: null,
    }));
  });

  it("writes nothing for an edit that changed nothing", async () => {
    vi.mocked(repo.findRow).mockResolvedValue({ id: "r1", name: "Same" });
    await service.recordChange({ slug: "resorts", action: "update", entityId: "r1", before: { id: "r1", name: "Same" }, actor });
    expect(repo.stampUpdated).not.toHaveBeenCalled();
    expect(repo.insertChange).not.toHaveBeenCalled();
  });

  it("records a delete with the name it had", async () => {
    await service.recordChange({ slug: "resorts", action: "delete", entityId: "r1", before: { id: "r1", name: "Gone" }, actor });
    expect(repo.findRow).not.toHaveBeenCalled();
    expect(repo.insertChange).toHaveBeenCalledWith(expect.objectContaining({ action: "delete", entityLabel: "Gone", changedFields: null }));
  });

  it("ignores a row that vanished and an unknown table", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(null);
    await service.recordChange({ slug: "resorts", action: "create", entityId: "r1", before: null, actor });
    await service.recordChange({ slug: "nope", action: "create", entityId: "r1", before: null, actor });
    expect(repo.insertChange).not.toHaveBeenCalled();
  });
});

describe("listChanges", () => {
  it("turns UK days into an inclusive instant range and trims the search", async () => {
    vi.mocked(repo.listChanges).mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 });
    await service.listChanges({ dateFrom: "2026-12-01", dateTo: "2026-12-15", search: " Sol ", page: 1, pageSize: 25 });
    const f = vi.mocked(repo.listChanges).mock.calls[0][0];
    expect(f.from?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(f.to?.toISOString()).toBe("2026-12-16T00:00:00.000Z");
    expect(f.search).toBe("Sol");
  });
  it("uses London midnight in summer", async () => {
    vi.mocked(repo.listChanges).mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 });
    await service.listChanges({ dateFrom: "2026-07-01", page: 1, pageSize: 25 });
    expect(vi.mocked(repo.listChanges).mock.calls[0][0].from?.toISOString()).toBe("2026-06-30T23:00:00.000Z");
  });
});

describe("stamps", () => {
  it("404s for an unknown table", async () => {
    await expect(service.stamps("nope", ["a"])).rejects.toMatchObject({ statusCode: 404 });
  });
});
