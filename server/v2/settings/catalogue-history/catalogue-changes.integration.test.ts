// Needs a live Postgres with the new tables: run with `npm run test:integration` against the throwaway test database.
// Written, not run by `npm test`.
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { accomodation_list, catalogueChanges, organization, resorts, user } from "@shared/schema";
import { catalogueHistoryService as service } from "./catalogue-history.service";
import { catalogueHistoryRepository as repo } from "./catalogue-history.repository";
import { findCatalogueEntry } from "./catalogue-registry";
import { makeOrg, makeUser, truncateAll } from "../../test/factories";

let orgA: { id: string };
let orgB: { id: string };
let agent: { id: string; name: string };
let platform: { id: string; name: string };

beforeEach(async () => {
  await truncateAll();
  await db.delete(catalogueChanges);
  orgA = await makeOrg({ name: "Agency A" });
  orgB = await makeOrg({ name: "Agency B" });
  agent = await makeUser({ name: "Ann Agent" });
  platform = await makeUser({ name: "Pat Platform", role: "platform_admin" });
});

async function addHotel(name: string, actor: { userId: string; orgId: string | null }) {
  const [row] = await db.insert(accomodation_list).values({ name }).returning();
  await service.recordChange({ slug: "accommodation-list", action: "create", entityId: row.id, before: null, actor });
  return row;
}

describe("catalogue history", () => {
  it("a quick-add stamps created_by / created_org_id / created_at and records a 'create' line", async () => {
    const row = await addHotel("Hotel Sol", { userId: agent.id, orgId: orgA.id });
    const [saved] = await db.select().from(accomodation_list).where(eq(accomodation_list.id, row.id));
    expect(saved).toMatchObject({ created_by: agent.id, created_org_id: orgA.id, updated_by: null, updated_at: null });
    expect(saved.created_at).toBeInstanceOf(Date);
    const page = await service.listChanges({ page: 1, pageSize: 25 });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      tableKey: "accommodation-list", entityId: row.id, entityLabel: "Hotel Sol", action: "create",
      actorUserId: agent.id, actorName: "Ann Agent", orgId: orgA.id, orgName: "Agency A", changedFields: null,
    });
  });

  it("a Super Admin edit stamps updated_* and records the field-by-field difference (org null)", async () => {
    const row = await addHotel("Hotel Sol", { userId: agent.id, orgId: orgA.id });
    const before = await service.snapshot("accommodation-list", row.id);
    await db.update(accomodation_list).set({ name: "Hotel Luna", description: "Sea view" }).where(eq(accomodation_list.id, row.id));
    await service.recordChange({ slug: "accommodation-list", action: "update", entityId: row.id, before, actor: { userId: platform.id, orgId: null } });
    const [saved] = await db.select().from(accomodation_list).where(eq(accomodation_list.id, row.id));
    expect(saved).toMatchObject({ updated_by: platform.id, created_by: agent.id });
    expect(saved.updated_at).toBeInstanceOf(Date);
    const edits = await service.listChanges({ action: "update", page: 1, pageSize: 25 });
    expect(edits.rows[0]).toMatchObject({
      entityLabel: "Hotel Luna", actorName: "Pat Platform", orgId: null,
      changedFields: { name: { from: "Hotel Sol", to: "Hotel Luna" }, description: { from: null, to: "Sea view" } },
    });
  });

  it("a delete is recorded with the name the entry had", async () => {
    const row = await addHotel("Hotel Gone", { userId: agent.id, orgId: orgA.id });
    const before = await service.snapshot("accommodation-list", row.id);
    await db.delete(accomodation_list).where(eq(accomodation_list.id, row.id));
    await service.recordChange({ slug: "accommodation-list", action: "delete", entityId: row.id, before, actor: { userId: platform.id, orgId: null } });
    const deletes = await service.listChanges({ action: "delete", page: 1, pageSize: 25 });
    expect(deletes.rows).toHaveLength(1);
    expect(deletes.rows[0]).toMatchObject({ entityLabel: "Hotel Gone", entityId: row.id });
  });

  it("filters by agency, type, action, text (LIKE escaped) and UK date; pages newest first", async () => {
    for (let i = 1; i <= 30; i++) await addHotel(`Hotel ${String(i).padStart(2, "0")}`, { userId: agent.id, orgId: i % 2 ? orgA.id : orgB.id });
    await addHotel("100%_Real", { userId: agent.id, orgId: orgA.id });
    const [{ id: resortId }] = await db.insert(resorts).values({ name: "Some Resort" }).returning();
    await service.recordChange({ slug: "resorts", action: "create", entityId: resortId, before: null, actor: { userId: agent.id, orgId: orgB.id } });

    const first = await service.listChanges({ page: 1, pageSize: 25 });
    expect(first.total).toBe(32);
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0].entityLabel).toBe("Some Resort"); // newest first
    expect((await service.listChanges({ page: 2, pageSize: 25 })).rows).toHaveLength(7);

    expect((await service.listChanges({ tableKey: "resorts", page: 1, pageSize: 25 })).total).toBe(1);
    expect((await service.listChanges({ orgId: orgA.id, page: 1, pageSize: 100 })).total).toBe(16);
    expect((await service.listChanges({ action: "update", page: 1, pageSize: 25 })).total).toBe(0);
    expect((await service.listChanges({ search: "100%_", page: 1, pageSize: 25 })).total).toBe(1);
    expect((await service.listChanges({ search: "%", page: 1, pageSize: 25 })).total).toBe(1); // a literal %, not "match all"

    const today = new Date().toISOString().slice(0, 10);
    expect((await service.listChanges({ dateFrom: today, dateTo: today, page: 1, pageSize: 100 })).total).toBeGreaterThanOrEqual(31);
    expect((await service.listChanges({ dateTo: "2000-01-01", page: 1, pageSize: 25 })).total).toBe(0);
  });

  it("stamps list added / last edited with names and agencies; rows from before the history are empty", async () => {
    const row = await addHotel("Hotel Sol", { userId: agent.id, orgId: orgA.id });
    const [old] = await db.insert(accomodation_list).values({ name: "Old Hotel" }).returning();
    const before = await service.snapshot("accommodation-list", row.id);
    await db.update(accomodation_list).set({ name: "Hotel Luna" }).where(eq(accomodation_list.id, row.id));
    await service.recordChange({ slug: "accommodation-list", action: "update", entityId: row.id, before, actor: { userId: platform.id, orgId: orgB.id } });

    const stamps = await repo.listStamps(findCatalogueEntry("accommodation-list")!, [row.id, old.id]);
    expect(stamps[row.id].created).toMatchObject({ byName: "Ann Agent", orgName: "Agency A" });
    expect(stamps[row.id].created.at).toBeTruthy();
    expect(stamps[row.id].updated).toMatchObject({ byName: "Pat Platform", orgName: "Agency B" });
    expect(stamps[old.id]).toEqual({
      created: { at: null, byName: null, orgName: null },
      updated: { at: null, byName: null, orgName: null },
    });
  });

  it("deleting the person or agency keeps the history line (no foreign key, stored name stays)", async () => {
    const row = await addHotel("Hotel Sol", { userId: agent.id, orgId: orgA.id });
    await db.delete(user).where(eq(user.id, agent.id));
    await db.delete(organization).where(eq(organization.id, orgA.id));
    const [line] = await db.select().from(catalogueChanges).where(eq(catalogueChanges.entityId, row.id));
    expect(line).toBeDefined();
    expect(line.actorName).toBe("Ann Agent");
  });
});
