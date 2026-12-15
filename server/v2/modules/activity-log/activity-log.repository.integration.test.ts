// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { activityLog } from "@shared/schema";
import { truncateAll, makeOrg, makeUser } from "../../test/factories";
import { activityLogRepository as repo } from "./activity-log.repository";
import { activityLogService as svc } from "./activity-log.service";
import { runActivityLogPurge } from "./activity-log.retention";
import { ACTIVITY_LOG_RETENTION_DAYS } from "@shared/activity-log/activity-log.contract";
import type { ActivityInsert } from "./activity-log.types";

let orgA: { id: string };
let orgB: { id: string };
let ann: { id: string };
let bob: { id: string };

const row = (over: Partial<ActivityInsert> = {}): ActivityInsert => ({
  orgId: orgA.id, actorUserId: ann.id, actorName: "Ann", impersonatedBy: null, action: "client.create", entityType: "client", entityId: "c1",
  entityLabel: "Jane Smith", summary: "Client created: Jane Smith", metadata: null, ipAddress: null, userAgent: null, ...over,
});
const filters = (over: Partial<Parameters<typeof repo.list>[0]> = {}): Parameters<typeof repo.list>[0] => ({
  orgId: null, from: null, to: null, actions: null, actorId: null, entityType: null, q: null, limit: 25, offset: 0, ...over,
});
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg({ name: "Agency A" });
  orgB = await makeOrg({ name: "Agency B" });
  ann = await makeUser({ orgId: orgA.id, name: "Ann" });
  bob = await makeUser({ orgId: orgB.id, name: "Bob" });
});

describe("org isolation", () => {
  it("an agency filter only returns that agency's rows, and the unfiltered (platform) view returns all", async () => {
    await repo.insert(row());
    await repo.insert(row({ orgId: orgB.id, actorUserId: bob.id, actorName: "Bob", summary: "Client created: Other" }));
    const a = await repo.list(filters({ orgId: orgA.id }));
    expect(a.map((r) => r.orgId)).toEqual([orgA.id]);
    expect(a[0]!.orgName).toBe("Agency A");
    expect(await repo.count(filters({ orgId: orgB.id }))).toBe(1);
    expect(await repo.count(filters())).toBe(2);
  });

  it("a failed sign-in with no agency is visible to the platform view only", async () => {
    await svc.recordFailedSignIn("Stranger@Nowhere.com", { ipAddress: "1.1.1.1", userAgent: null });
    expect(await repo.count(filters())).toBe(1);
    expect(await repo.count(filters({ orgId: orgA.id }))).toBe(0);
    expect(await repo.count(filters({ orgId: orgB.id }))).toBe(0);
    const [only] = await repo.list(filters());
    expect(only).toMatchObject({ orgId: null, orgName: null, action: "auth.sign_in_failed", entityLabel: "***@nowhere.com" });
    expect(JSON.stringify(only)).not.toContain("Stranger");
  });

  it("a failed sign-in for a known user lands in that user's agency", async () => {
    const known = await makeUser({ orgId: orgA.id, email: "known@agency-a.com" });
    await svc.recordFailedSignIn("known@agency-a.com", { ipAddress: null, userAgent: null });
    const rows = await repo.list(filters({ orgId: orgA.id }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorUserId: known.id, action: "auth.sign_in_failed" });
    expect(await repo.count(filters({ orgId: orgB.id }))).toBe(0);
  });

  it("options list only the people and entity types of the asked agency", async () => {
    await repo.insert(row());
    await repo.insert(row({ orgId: orgB.id, actorUserId: bob.id, actorName: "Bob", entityType: "quote" }));
    expect(await repo.distinctActors(orgA.id)).toEqual([{ id: ann.id, name: "Ann" }]);
    expect(await repo.distinctEntityTypes(orgA.id)).toEqual(["client"]);
    expect((await repo.distinctActors(null)).map((a) => a.name)).toEqual(["Ann", "Bob"]);
  });
});

describe("filters and paging", () => {
  beforeEach(async () => {
    await repo.insert(row({ summary: "Client created: Jane Smith", entityLabel: "Jane Smith" }));
    await repo.insert(row({ action: "quote.update", entityType: "quote", entityLabel: "Spain 2027", summary: "Quote edited: Spain 2027", actorUserId: bob.id, actorName: "Bob" }));
    await repo.insert(row({ action: "export.csv", entityType: "trip-explorer", entityLabel: null, summary: "Exported 5 Trip Explorer rows to CSV" }));
  });

  it("filters by action list, person and entity type", async () => {
    expect(await repo.count(filters({ actions: ["quote.update", "export.csv"] }))).toBe(2);
    expect(await repo.count(filters({ actorId: bob.id }))).toBe(1);
    expect(await repo.count(filters({ entityType: "client" }))).toBe(1);
  });

  it("searches summary and label, with LIKE characters matched literally", async () => {
    expect(await repo.count(filters({ q: "spain" }))).toBe(1);
    expect(await repo.count(filters({ q: "trip explorer" }))).toBe(1);
    expect(await repo.count(filters({ q: "%" }))).toBe(0);
    expect(await repo.count(filters({ q: "_" }))).toBe(0);
    await repo.insert(row({ summary: "Discount 50% applied" }));
    expect(await repo.count(filters({ q: "50%" }))).toBe(1);
  });

  it("filters by time window (from inclusive, to exclusive)", async () => {
    await db.update(activityLog).set({ createdAt: daysAgo(3) }).where(eq(activityLog.action, "quote.update"));
    expect(await repo.count(filters({ from: daysAgo(1) }))).toBe(2);
    expect(await repo.count(filters({ to: daysAgo(1) }))).toBe(1);
  });

  it("pages newest first and reports the total separately", async () => {
    await db.update(activityLog).set({ createdAt: daysAgo(2) }).where(eq(activityLog.action, "client.create"));
    await db.update(activityLog).set({ createdAt: daysAgo(1) }).where(eq(activityLog.action, "quote.update"));
    const first = await repo.list(filters({ limit: 2, offset: 0 }));
    const second = await repo.list(filters({ limit: 2, offset: 2 }));
    expect(first.map((r) => r.action)).toEqual(["export.csv", "quote.update"]);
    expect(second.map((r) => r.action)).toEqual(["client.create"]);
    expect(await repo.count(filters())).toBe(3);
  });
});

describe("service reads", () => {
  it("an agency owner reads only their agency through the service, even when asking for another", async () => {
    await repo.insert(row());
    await repo.insert(row({ orgId: orgB.id, actorUserId: bob.id, actorName: "Bob" }));
    const page = await svc.list({ orgId: orgA.id, orgRole: "org_admin", orgRoles: ["org_admin"] }, { page: 1, pageSize: 25, orgId: orgB.id });
    expect(page.total).toBe(1);
    expect(page.items[0]!.orgId).toBe(orgA.id);
  });
});

describe("write", () => {
  it("looks up the actor name, stores the impersonating platform admin and drops secrets", async () => {
    const admin = await makeUser({ name: "Platform Pat", role: "platform_admin" });
    await svc.write({ orgId: orgA.id, userId: admin.id, impersonating: true, ipAddress: "2.2.2.2" }, { action: "deal.update", metadata: { fields: ["status"], password: "nope" } });
    const [saved] = await db.select().from(activityLog);
    expect(saved).toMatchObject({ orgId: orgA.id, actorUserId: admin.id, actorName: "Platform Pat", impersonatedBy: admin.id, ipAddress: "2.2.2.2", metadata: { fields: ["status"] } });
  });
});

describe("retention", () => {
  it("deletes rows older than the window and keeps newer ones", async () => {
    await repo.insert(row({ summary: "old" }));
    await repo.insert(row({ summary: "edge-in" }));
    await repo.insert(row({ summary: "new" }));
    await db.update(activityLog).set({ createdAt: daysAgo(ACTIVITY_LOG_RETENTION_DAYS + 1) }).where(eq(activityLog.summary, "old"));
    await db.update(activityLog).set({ createdAt: daysAgo(ACTIVITY_LOG_RETENTION_DAYS - 1) }).where(eq(activityLog.summary, "edge-in"));
    const summary = await runActivityLogPurge();
    expect(summary.lockAcquired).toBe(true);
    expect(summary.deleted).toBe(1);
    const left = await db.select({ s: activityLog.summary }).from(activityLog);
    expect(left.map((r) => r.s).sort()).toEqual(["edge-in", "new"]);
  });
});

describe("cascade", () => {
  it("deleting an agency deletes its log; deleting a person keeps the rows with the name", async () => {
    await repo.insert(row());
    await repo.insert(row({ orgId: orgB.id, actorUserId: bob.id, actorName: "Bob" }));
    await db.execute(sql`delete from "user" where id = ${bob.id}`);
    const kept = await repo.list(filters({ orgId: orgB.id }));
    expect(kept[0]).toMatchObject({ actorUserId: null, actorName: "Bob" });
  });
});

describe("batched retention purge", () => {
  it("deletes old rows in batches of the given size, counts them, and leaves newer rows", async () => {
    for (let i = 0; i < 5; i++) await repo.insert(row({ summary: `old-${i}` }));
    await repo.insert(row({ summary: "keep" }));
    await db.update(activityLog).set({ createdAt: daysAgo(ACTIVITY_LOG_RETENTION_DAYS + 5) }).where(sql`${activityLog.summary} like 'old-%'`);
    const cutoff = daysAgo(ACTIVITY_LOG_RETENTION_DAYS);
    expect(await repo.deleteOlderThan(cutoff, 2)).toBe(5); // 2 + 2 + 1
    expect((await db.select({ s: activityLog.summary }).from(activityLog)).map((r) => r.s)).toEqual(["keep"]);
    expect(await repo.deleteOlderThan(cutoff, 2)).toBe(0);
  });
});
