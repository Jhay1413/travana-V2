import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./activity-log.repository", () => ({
  activityLogRepository: {
    insert: vi.fn(),
    insertMany: vi.fn(),
    list: vi.fn(),
    count: vi.fn(),
    distinctActors: vi.fn(),
    distinctEntityTypes: vi.fn(),
    deleteOlderThan: vi.fn(),
    findUserName: vi.fn(),
    findUserOrgIds: vi.fn(),
    findUserIdByEmail: vi.fn(),
  },
}));

import { activityLogService, maskEmail, resetFailedSignInDedupe, sanitizeMetadata } from "./activity-log.service";
import { activityLogRepository as repo } from "./activity-log.repository";
import { ACTIVITY_LOG_RETENTION_DAYS, activityActionsInCategory } from "@shared/activity-log/activity-log.contract";
import { AppError } from "../../utils/error-handler";
import { activityRequestContext } from "./activity-log.request-context";

const flush = () => new Promise((r) => setImmediate(r));
const O1 = "11111111-1111-1111-1111-111111111111";
const adminScope = { orgId: O1, orgRole: "org_admin" as const, orgRoles: ["org_admin" as const] };
const query = { page: 1, pageSize: 25 };

beforeEach(() => {
  resetFailedSignInDedupe();
  vi.resetAllMocks();
  vi.mocked(repo.insert).mockResolvedValue(undefined);
  vi.mocked(repo.insertMany).mockResolvedValue(undefined);
  vi.mocked(repo.list).mockResolvedValue([]);
  vi.mocked(repo.count).mockResolvedValue(0);
  vi.mocked(repo.findUserName).mockResolvedValue("Jane Agent");
  vi.mocked(repo.findUserOrgIds).mockResolvedValue([]);
  vi.mocked(repo.findUserIdByEmail).mockResolvedValue(null);
});

describe("sanitizeMetadata", () => {
  it("drops anything that looks like a secret or a message body", () => {
    const out = sanitizeMetadata({ password: "x", resetToken: "t", body: "hello", messageBody: "hi", html: "<p>", content: "c", text: "t", message: "m", channel: "sms", count: 3, ok: true });
    expect(out).toEqual({ channel: "sms", count: 3, ok: true });
  });
  it("clips long strings, keeps short arrays, ignores undefined and returns null when empty", () => {
    const out = sanitizeMetadata({ a: "x".repeat(500), list: ["a", "b"], gone: undefined });
    expect((out?.a as string).length).toBeLessThanOrEqual(200);
    expect(out?.list).toEqual(["a", "b"]);
    expect(sanitizeMetadata({ password: "x" })).toBeNull();
    expect(sanitizeMetadata(null)).toBeNull();
  });
  it("sanitises one nested level and drops secrets inside it", () => {
    expect(sanitizeMetadata({ nested: { token: "t", id: "i" } })).toEqual({ nested: { id: "i" } });
  });
});

describe("maskEmail", () => {
  it("keeps only the domain", () => {
    expect(maskEmail("Jane.Smith@Example.com")).toBe("***@example.com");
    expect(maskEmail("no-at-sign")).toBe("***");
  });
});

describe("activityLogService.write / record", () => {
  it("stores who, where and what, with the actor's name looked up", async () => {
    await activityLogService.write(
      { orgId: O1, userId: "u1", ipAddress: "1.2.3.4", userAgent: "ua" },
      { action: "client.create", entityType: "client", entityId: "c1", entityLabel: "Jane Smith", summary: "Created a client", metadata: { fields: ["a"], password: "no" } },
    );
    expect(repo.insert).toHaveBeenCalledWith(expect.objectContaining({
      orgId: O1, actorUserId: "u1", actorName: "Jane Agent", impersonatedBy: null, action: "client.create", entityType: "client",
      entityId: "c1", entityLabel: "Jane Smith", summary: "Created a client", metadata: { fields: ["a"] }, ipAddress: "1.2.3.4", userAgent: "ua",
    }));
  });

  it("records the platform admin as impersonator when acting inside an agency", async () => {
    await activityLogService.write({ orgId: O1, userId: "admin1", impersonating: true }, { action: "deal.update" });
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ actorUserId: "admin1", impersonatedBy: "admin1" });
  });

  it("an empty org id is stored as no agency", async () => {
    await activityLogService.write({ orgId: "", userId: "u1" }, { action: "auth.sign_in" });
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ orgId: null });
  });

  it("never throws when the database write fails", async () => {
    vi.mocked(repo.insert).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(activityLogService.write({ orgId: O1, userId: "u1" }, { action: "deal.create" })).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("record returns at once (fire-and-forget) and still never throws", async () => {
    vi.mocked(repo.insert).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(activityLogService.record({ orgId: O1, userId: "u1" }, { action: "deal.create" })).toBeUndefined();
    await flush();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("recordMany writes every entry in one insert", async () => {
    activityLogService.recordMany({ orgId: O1, userId: "u1" }, [{ action: "deal.reassign" }, { action: "deal.reassign" }]);
    await flush();
    expect(repo.insertMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(repo.insertMany).mock.calls[0]![0]).toHaveLength(2);
  });
});

describe("activityLogService.recordEntity", () => {
  it("builds the summary from the label and the entity", async () => {
    activityLogService.recordEntity({ orgId: O1, userId: "u1" }, "client.update", { type: "client", id: "c1", label: "Jane Smith" });
    await flush();
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ action: "client.update", entityType: "client", entityLabel: "Jane Smith", summary: "Client edited: Jane Smith" });
  });
  it("logs nothing when nobody is acting (an internal call with a trusted scope)", async () => {
    activityLogService.recordEntity({ orgId: null }, "quote.create", { type: "quote", id: "q1" });
    await flush();
    expect(repo.insert).not.toHaveBeenCalled();
  });
});

describe("failed and signed-out sign-ins", () => {
  it("unknown email: one row with no agency and a masked address", async () => {
    await activityLogService.recordFailedSignIn("Stranger@Evil.com", { ipAddress: "9.9.9.9", userAgent: "ua" });
    expect(repo.insert).toHaveBeenCalledTimes(1);
    const row = vi.mocked(repo.insert).mock.calls[0]![0];
    expect(row).toMatchObject({ orgId: null, actorUserId: null, action: "auth.sign_in_failed", entityLabel: "***@evil.com", ipAddress: "9.9.9.9" });
    expect(JSON.stringify(row)).not.toContain("Stranger");
  });
  it("known user: one row per agency they belong to", async () => {
    vi.mocked(repo.findUserIdByEmail).mockResolvedValue("u1");
    vi.mocked(repo.findUserOrgIds).mockResolvedValue([O1, "22222222-2222-2222-2222-222222222222"]);
    await activityLogService.recordFailedSignIn("jane@agency.com", { ipAddress: null, userAgent: null });
    expect(repo.insert).toHaveBeenCalledTimes(2);
    expect(vi.mocked(repo.insert).mock.calls.map((c) => c[0].orgId)).toEqual([O1, "22222222-2222-2222-2222-222222222222"]);
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ actorUserId: "u1", entityId: "u1" });
  });
  it("uses the user id the sign-in already found and does not look the email up again", async () => {
    vi.mocked(repo.findUserOrgIds).mockResolvedValue([O1]);
    await activityLogService.recordFailedSignIn("known@agency.com", { ipAddress: "2.2.2.2", userAgent: null }, "u9");
    expect(repo.findUserIdByEmail).not.toHaveBeenCalled();
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ actorUserId: "u9", orgId: O1 });
    // null = "already known to have no account": still no lookup
    await activityLogService.recordFailedSignIn("nobody@agency.com", { ipAddress: "2.2.2.2", userAgent: null }, null);
    expect(repo.findUserIdByEmail).not.toHaveBeenCalled();
    expect(vi.mocked(repo.insert).mock.calls[1]![0]).toMatchObject({ actorUserId: null, orgId: null });
  });
  it("logs one failed sign-in per IP + email per minute, then again after the minute", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
      const info = { ipAddress: "3.3.3.3", userAgent: null };
      await activityLogService.recordFailedSignIn("Spray@x.com", info);
      await activityLogService.recordFailedSignIn("spray@x.com", info); // same email, any case
      await activityLogService.recordFailedSignIn("spray@x.com", info);
      expect(repo.insert).toHaveBeenCalledTimes(1);
      await activityLogService.recordFailedSignIn("other@x.com", info); // another email
      await activityLogService.recordFailedSignIn("spray@x.com", { ipAddress: "4.4.4.4", userAgent: null }); // another IP
      expect(repo.insert).toHaveBeenCalledTimes(3);
      vi.setSystemTime(new Date("2026-12-15T10:01:01Z"));
      await activityLogService.recordFailedSignIn("spray@x.com", info);
      expect(repo.insert).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });
  it("sign-out is logged against the user's home agency", async () => {
    vi.mocked(repo.findUserOrgIds).mockResolvedValue([O1]);
    await activityLogService.recordSignOut("u1", { ipAddress: "1.1.1.1", userAgent: null });
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ orgId: O1, action: "auth.sign_out", actorUserId: "u1" });
  });
  it("never throws when the lookup fails", async () => {
    vi.mocked(repo.findUserIdByEmail).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(activityLogService.recordFailedSignIn("a@b.com", { ipAddress: null, userAgent: null })).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("activityLogService.list", () => {
  it("an agency owner is held to their own agency, whatever orgId they ask for", async () => {
    await activityLogService.list(adminScope, { ...query, orgId: "33333333-3333-3333-3333-333333333333" });
    expect(vi.mocked(repo.list).mock.calls[0]![0]).toMatchObject({ orgId: O1, limit: 25, offset: 0 });
    expect(vi.mocked(repo.count).mock.calls[0]![0]).toMatchObject({ orgId: O1 });
  });
  it("fails closed when an owner has no agency", async () => {
    await expect(activityLogService.list({ ...adminScope, orgId: "" }, query)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.list).not.toHaveBeenCalled();
  });
  it("refuses a branch manager and an agent", async () => {
    for (const role of ["branch_manager", "agent", "referral_agent"] as const) {
      await expect(activityLogService.list({ orgId: O1, orgRole: role, orgRoles: [role] }, query)).rejects.toBeInstanceOf(AppError);
    }
  });
  it("a platform admin sees every agency, or one when asked", async () => {
    const platform = { orgId: "", orgRole: "platform_admin" as const, orgRoles: ["platform_admin" as const] };
    await activityLogService.list(platform, query);
    expect(vi.mocked(repo.list).mock.calls[0]![0].orgId).toBeNull();
    await activityLogService.list(platform, { ...query, orgId: O1 });
    expect(vi.mocked(repo.list).mock.calls[1]![0].orgId).toBe(O1);
  });
  it("a platform admin impersonating an agency is held to that agency like an owner", async () => {
    await activityLogService.list({ orgId: O1, orgRole: "org_admin", orgRoles: ["org_admin"], impersonating: true }, { ...query, orgId: "33333333-3333-3333-3333-333333333333" });
    expect(vi.mocked(repo.list).mock.calls[0]![0].orgId).toBe(O1);
  });
  it("turns UK days into an inclusive range (to is the start of the next UK day)", async () => {
    await activityLogService.list(adminScope, { ...query, from: "2026-12-10", to: "2026-12-10" });
    const f = vi.mocked(repo.list).mock.calls[0]![0];
    expect(f.from?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(f.to?.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    await activityLogService.list(adminScope, { ...query, from: "2026-07-01", to: "2026-07-01" });
    expect(vi.mocked(repo.list).mock.calls[1]![0].from?.toISOString()).toBe("2026-06-30T23:00:00.000Z");
  });
  it("a category filters on every action in it; an action beats a category; unknown ones are 400", async () => {
    await activityLogService.list(adminScope, { ...query, category: "Clients" });
    expect(vi.mocked(repo.list).mock.calls[0]![0].actions).toEqual(activityActionsInCategory("Clients"));
    await activityLogService.list(adminScope, { ...query, category: "Clients", action: "deal.create" });
    expect(vi.mocked(repo.list).mock.calls[1]![0].actions).toEqual(["deal.create"]);
    await expect(activityLogService.list(adminScope, { ...query, action: "nope" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(activityLogService.list(adminScope, { ...query, category: "Nope" })).rejects.toMatchObject({ statusCode: 400 });
  });
  it("pages and maps rows with label, category and the impersonated flag", async () => {
    vi.mocked(repo.count).mockResolvedValue(60);
    vi.mocked(repo.list).mockResolvedValue([{
      id: "r1", orgId: O1, orgName: "Acme", actorUserId: "u1", actorName: "Jane", impersonatedBy: "admin", action: "client.create",
      entityType: "client", entityId: "c1", entityLabel: "Jane Smith", summary: "s", metadata: null, createdAt: new Date("2026-12-10T10:00:00Z"),
    }]);
    const page = await activityLogService.list(adminScope, { ...query, page: 3, pageSize: 10 });
    expect(vi.mocked(repo.list).mock.calls[0]![0]).toMatchObject({ limit: 10, offset: 20 });
    expect(page).toMatchObject({ total: 60, page: 3, pageSize: 10 });
    expect(page.items[0]).toMatchObject({ label: "Client created", category: "Clients", impersonated: true, createdAt: "2026-12-10T10:00:00.000Z" });
  });
  it("passes the person, entity type and trimmed search through", async () => {
    await activityLogService.list(adminScope, { ...query, actorId: "u9", entityType: "quote", q: "  smith " });
    expect(vi.mocked(repo.list).mock.calls[0]![0]).toMatchObject({ actorId: "u9", entityType: "quote", q: "smith" });
  });
});

describe("activityLogService.options / purge", () => {
  it("options are scoped like the list", async () => {
    vi.mocked(repo.distinctActors).mockResolvedValue([{ id: "u1", name: "Jane" }]);
    vi.mocked(repo.distinctEntityTypes).mockResolvedValue(["client"]);
    expect(await activityLogService.options(adminScope, "33333333-3333-3333-3333-333333333333")).toEqual({ actors: [{ id: "u1", name: "Jane" }], entityTypes: ["client"] });
    expect(repo.distinctActors).toHaveBeenCalledWith(O1);
  });
  it("purge deletes everything older than the retention window", async () => {
    vi.mocked(repo.deleteOlderThan).mockResolvedValue(4);
    const now = new Date("2026-12-15T12:00:00Z");
    expect(await activityLogService.purgeOlderThan(now)).toBe(4);
    const cutoff = vi.mocked(repo.deleteOlderThan).mock.calls[0]![0];
    expect(now.getTime() - cutoff.getTime()).toBe(ACTIVITY_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  });
});

describe("Super Admin edits inside an agency are marked", () => {
  const inRequest = (over: Record<string, unknown>, fn: () => void) => {
    const req = { ip: "1.1.1.1", headers: {}, socket: {}, user: { authType: "password", userId: "admin1" }, orgId: "", ...over };
    activityRequestContext(req as never, {} as never, fn);
  };
  it("a non-impersonating Super Admin editing an agency (orgId override) shows as the impersonator", async () => {
    inRequest({ orgRole: "platform_admin" }, () => {
      activityLogService.recordFromRequest({ action: "settings.ai.change", entityType: "bot-config", summary: "Changed the AI assistant reply mode" }, { orgId: O1 });
    });
    await flush();
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ orgId: O1, actorUserId: "admin1", impersonatedBy: "admin1" });
  });
  it("recordEntity from a Super Admin's request is marked the same way", async () => {
    inRequest({ orgRole: "platform_admin" }, () => {
      activityLogService.recordEntity({ orgId: O1, userId: "admin1" }, "settings.ai.change", { type: "bot-config" }, { summary: "Changed the AI assistant settings" });
    });
    await flush();
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ impersonatedBy: "admin1" });
  });
  it("an agency owner's own edit is not marked", async () => {
    inRequest({ orgRole: "org_admin", orgId: O1 }, () => {
      activityLogService.recordFromRequest({ action: "settings.ai.change", summary: "x" });
    });
    await flush();
    expect(vi.mocked(repo.insert).mock.calls[0]![0]).toMatchObject({ impersonatedBy: null });
  });
});
