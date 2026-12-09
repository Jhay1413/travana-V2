import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { adminAuditLog, hrLeavesTable, hrRecordsTable, user } from "@shared/schema";
import { organizationTeamRepository as repo } from "./organization-team.repository";
import { platformAdminAuditRepository } from "../platform-admin/platform-admin-audit.repository";
import { userRepository } from "../user/user.repository";
import { truncateAll, makeOrg, makeBranch, makeUser, makeBranchMember } from "../../test/factories";

// Verifies the REAL SQL behind the Teams page (leave covering today, shop staff join, multi-prefix
// history, last_active_at). Written for the integration config (npm run test:integration); not part of
// `npm test`, and not run by the agent that wrote it (no test database).

let org: { id: string };
let otherOrg: { id: string };
let shopA: { id: string };
let shopB: { id: string };
let homeBranch: { id: string };
let admin: { id: string };

async function leave(userId: string, status: string, fromDate: string, toDate: string, orgId = org.id) {
  const [record] = await db
    .insert(hrRecordsTable)
    .values({ orgId, userId })
    .onConflictDoNothing({ target: hrRecordsTable.userId })
    .returning();
  const hrRecordId = record?.id ?? (await db.select().from(hrRecordsTable).where(eq(hrRecordsTable.userId, userId)))[0].id;
  await db.insert(hrLeavesTable).values({ hrRecordId, type: "Annual", status, fromDate, toDate });
}

async function audit(action: string, targetOrgId: string, over: { createdAt?: Date; metadata?: Record<string, unknown> } = {}) {
  await db.insert(adminAuditLog).values({
    actorUserId: admin.id, action, targetOrgId, metadata: over.metadata ?? {}, createdAt: over.createdAt ?? new Date(),
  });
}

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
  otherOrg = await makeOrg();
  shopA = await makeBranch(org.id, { name: "Alpha" });
  shopB = await makeBranch(org.id, { name: "Beta" });
  homeBranch = await makeBranch(org.id, { name: "Home", branchType: "homeworker" });
  admin = await makeUser({ orgId: org.id, orgRole: "org_admin" });
});

describe("listApprovedLeavesEndingOnOrAfter", () => {
  it("returns approved leaves that have not ended; skips pending / rejected / cancelled, ended-yesterday, and other orgs", async () => {
    const u = await makeUser({ orgId: org.id, orgRole: "agent" });
    const v = await makeUser({ orgId: org.id, orgRole: "agent" });
    const w = await makeUser({ orgId: otherOrg.id, orgRole: "agent" });
    await leave(u.id, "Approved", "2026-12-07", "2026-12-10");
    await leave(u.id, "Approved", "2026-12-01", "2026-12-07"); // ended yesterday
    await leave(u.id, "Approved", "2026-12-20", "2026-12-22"); // future: still returned (chains)
    await leave(v.id, "Pending", "2026-12-08", "2026-12-09");
    await leave(v.id, "Rejected", "2026-12-08", "2026-12-09");
    await leave(v.id, "Cancelled", "2026-12-08", "2026-12-09");
    await leave(w.id, "Approved", "2026-12-08", "2026-12-09", otherOrg.id);

    const rows = await repo.listApprovedLeavesEndingOnOrAfter(org.id, "2026-12-08");

    expect(rows.map((r) => [r.userId, r.fromDate, r.toDate]).sort()).toEqual([
      [u.id, "2026-12-07", "2026-12-10"],
      [u.id, "2026-12-20", "2026-12-22"],
    ]);
  });
});

describe("listShopStaff", () => {
  it("lists active shops by name with active, accepted, non-banned people only; homeworker branches are not shops", async () => {
    const active = await makeUser({ orgId: org.id, orgRole: "agent" });
    const suspended = await makeUser({ orgId: org.id, orgRole: "agent" });
    const pending = await makeUser({ orgId: org.id, orgRole: "agent", inviteToken: "tok" });
    const removed = await makeUser({ orgId: org.id, orgRole: "agent", banned: true, banReason: "Removed by admin" });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: active.id, orgRole: "agent" });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: suspended.id, orgRole: "agent", isActive: false });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: pending.id, orgRole: "agent" });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: removed.id, orgRole: "agent" });
    await makeBranchMember({ orgId: org.id, branchId: homeBranch.id, userId: active.id, orgRole: "homeworker" });
    await makeBranch(org.id, { name: "Closed", isActive: false });

    const rows = await repo.listShopStaff(org.id);

    expect(rows.map((r) => r.branchName)).toEqual(expect.arrayContaining(["Alpha", "Beta"]));
    expect(rows.some((r) => r.branchName === "Home" || r.branchName === "Closed")).toBe(false);
    const alphaPeople = rows.filter((r) => r.branchId === shopA.id && r.userId).map((r) => r.userId);
    expect(alphaPeople).toEqual([active.id]);
    // Beta has nobody: present once with null person columns.
    expect(rows.filter((r) => r.branchId === shopB.id)).toEqual([expect.objectContaining({ userId: null })]);
  });
});

describe("listVisibleMembers", () => {
  it("excludes pending invites and removed people, includes suspended ones, and limits to a shop when asked", async () => {
    const a = await makeUser({ orgId: org.id, orgRole: "agent" });
    const b = await makeUser({ orgId: org.id, orgRole: "agent" });
    const suspended = await makeUser({ orgId: org.id, orgRole: "agent" });
    await makeUser({ orgId: org.id, orgRole: "agent", inviteToken: "tok" });
    await makeUser({ orgId: org.id, orgRole: "agent", banned: true, banReason: "Removed by admin" });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: a.id, orgRole: "agent" });
    await makeBranchMember({ orgId: org.id, branchId: shopB.id, userId: b.id, orgRole: "agent" });
    await makeBranchMember({ orgId: org.id, branchId: shopA.id, userId: suspended.id, orgRole: "agent", isActive: false });

    const all = (await repo.listVisibleMembers(org.id, null)).map((r) => r.userId);
    expect(all).toEqual(expect.arrayContaining([a.id, b.id, suspended.id, admin.id]));
    expect(all).toHaveLength(4);

    const onlyA = (await repo.listVisibleMembers(org.id, shopA.id)).map((r) => r.userId).sort();
    expect(onlyA).toEqual([a.id, suspended.id].sort());
  });
});

describe("findOrgHistory with several prefixes", () => {
  it("returns matching rows from all prefixes in one newest-first query, scoped to the org, honouring the limit", async () => {
    await audit("member.suspend", org.id, { createdAt: new Date("2026-12-01T10:00:00Z") });
    await audit("invite.send", org.id, { createdAt: new Date("2026-12-02T10:00:00Z") });
    await audit("user.role.add", org.id, { createdAt: new Date("2026-12-03T10:00:00Z") });
    await audit("homeworker.share.change", org.id, { createdAt: new Date("2026-12-04T10:00:00Z") });
    await audit("homeworker.statement.finalise", org.id, { createdAt: new Date("2026-12-05T10:00:00Z") });
    await audit("targets.shop.set", org.id, { createdAt: new Date("2026-12-06T10:00:00Z") });
    await audit("member.remove", otherOrg.id, { createdAt: new Date("2026-12-07T10:00:00Z") });

    const rows = await platformAdminAuditRepository.findOrgHistory(
      org.id, ["member.", "invite.", "user.role.", "homeworker.share.", "homeworker.archive"], 10,
    );
    expect(rows.map((r) => r.action)).toEqual(["homeworker.share.change", "user.role.add", "invite.send", "member.suspend"]);

    const limited = await platformAdminAuditRepository.findOrgHistory(org.id, ["member.", "invite."], 1);
    expect(limited.map((r) => r.action)).toEqual(["invite.send"]);
  });

  it("keeps the single-prefix form working", async () => {
    await audit("targets.shop.set", org.id);
    await audit("member.suspend", org.id);
    const rows = await platformAdminAuditRepository.findOrgHistory(org.id, "targets.", 10);
    expect(rows.map((r) => r.action)).toEqual(["targets.shop.set"]);
  });
});

describe("last_active_at", () => {
  it("is null for a new user, and touchLastActive sets it without touching updatedAt", async () => {
    const u = await makeUser({ orgId: org.id, orgRole: "agent" });
    const [before] = await db.select().from(user).where(eq(user.id, u.id));
    expect(before.lastActiveAt).toBeNull();

    const at = new Date("2026-12-08T10:00:00Z");
    await userRepository.touchLastActive(u.id, at);

    const [after] = await db.select().from(user).where(eq(user.id, u.id));
    expect(after.lastActiveAt?.toISOString()).toBe(at.toISOString());
    expect(after.updatedAt.toISOString()).toBe(before.updatedAt.toISOString());
    const members = await repo.listVisibleMembers(org.id, null);
    expect(members.find((m) => m.userId === u.id)?.lastActiveAt?.toISOString()).toBe(at.toISOString());
  });
});
