import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../platform-admin/platform-admin-audit.repository", () => ({
  platformAdminAuditRepository: { create: vi.fn(), findOrgHistory: vi.fn() },
}));

vi.mock("../activity-log/activity-log.service", () => ({
  activityLogService: { record: vi.fn() },
  maskEmail: (e: string) => "***@" + e.split("@")[1],
}));

import { activityLogService } from "../activity-log/activity-log.service";
import { organizationAuditService } from "./organization-audit.service";
import { platformAdminAuditRepository } from "../platform-admin/platform-admin-audit.repository";

const actor = { userId: "a1", ipAddress: "9.9.9.9", userAgent: "ua", impersonating: false };

beforeEach(() => vi.clearAllMocks());

describe("organizationAuditService.record", () => {
  it("writes an admin_audit_log row with actor, org, target, ip and user agent", async () => {
    await organizationAuditService.record({
      actor, action: "member.suspend", orgId: "o1", targetUserId: "u2", metadata: { notified: true },
    });

    expect(platformAdminAuditRepository.create).toHaveBeenCalledWith({
      actorUserId: "a1", action: "member.suspend", targetOrgId: "o1", targetUserId: "u2",
      metadata: { notified: true }, ipAddress: "9.9.9.9", userAgent: "ua",
    });
  });

  it("flags impersonation in the metadata", async () => {
    await organizationAuditService.record({
      actor: { ...actor, impersonating: true }, action: "member.remove", orgId: "o1",
    });

    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0][0]).toMatchObject({
      targetUserId: null, metadata: { impersonating: true },
    });
  });

  it("swallows a failed audit write: the action is already committed", async () => {
    vi.mocked(platformAdminAuditRepository.create).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      organizationAuditService.record({ actor, action: "invite.send", orgId: "o1" }),
    ).resolves.toBeUndefined();

    spy.mockRestore();
  });
});

describe("organizationAuditService.record activity log mirror", () => {
  it("also writes the agency's activity log, with the target, the impersonation flag and the request details", async () => {
    await organizationAuditService.record({ actor: { ...actor, impersonating: true }, action: "member.suspend", orgId: "o1", targetUserId: "u2", metadata: { notified: true } });
    expect(activityLogService.record).toHaveBeenCalledWith(
      { orgId: "o1", userId: "a1", impersonating: true, ipAddress: "9.9.9.9", userAgent: "ua" },
      expect.objectContaining({ action: "member.suspend", entityType: "user", entityId: "u2", metadata: { notified: true } }),
    );
  });

  it("masks a typed email before it reaches the activity log, but not the audit table", async () => {
    await organizationAuditService.record({ actor, action: "invite.send", orgId: "o1", metadata: { email: "jane@agency.com", orgRole: "agent" } });
    expect(vi.mocked(activityLogService.record).mock.calls[0]![1].metadata).toEqual({ orgRole: "agent", email: "***@agency.com" });
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0].metadata).toMatchObject({ email: "jane@agency.com" });
  });

  it("still mirrors when the admin audit write fails", async () => {
    vi.mocked(platformAdminAuditRepository.create).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await organizationAuditService.record({ actor, action: "member.remove", orgId: "o1" });
    expect(activityLogService.record).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("organizationAuditService.listTargetEntries", () => {
  it("reads this organisation's targets.* rows through the audit repository", async () => {
    vi.mocked(platformAdminAuditRepository.findOrgHistory).mockResolvedValue([]);
    await expect(organizationAuditService.listTargetEntries("o1", 6)).resolves.toEqual([]);
    expect(platformAdminAuditRepository.findOrgHistory).toHaveBeenCalledWith("o1", "targets.", 6);
  });
});

describe("organizationAuditService.listTeamEntries", () => {
  it("reads the team change-log actions in ONE call with several prefixes, leaving statement actions out", async () => {
    vi.mocked(platformAdminAuditRepository.findOrgHistory).mockResolvedValue([]);
    await expect(organizationAuditService.listTeamEntries("o1", 6)).resolves.toEqual([]);
    expect(platformAdminAuditRepository.findOrgHistory).toHaveBeenCalledTimes(1);
    const [orgId, prefixes, limit] = vi.mocked(platformAdminAuditRepository.findOrgHistory).mock.calls[0];
    expect(orgId).toBe("o1");
    expect(limit).toBe(6);
    expect(prefixes).toEqual(["member.", "invite.", "user.role.", "homeworker.share.", "homeworker.archive"]);
    expect((prefixes as string[]).some((p) => "homeworker.statement.finalise".startsWith(p))).toBe(false);
  });

  it("accepts the two new homeworker actions", async () => {
    await organizationAuditService.record({ actor, action: "homeworker.share.change", orgId: "o1", targetUserId: "hw1", metadata: { branchId: "b1" } });
    await organizationAuditService.record({ actor, action: "homeworker.archive", orgId: "o1", targetUserId: "hw1" });
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls.map((c) => c[0].action)).toEqual(["homeworker.share.change", "homeworker.archive"]);
  });
});
