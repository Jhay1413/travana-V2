import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { list: vi.fn(), findByEmail: vi.fn(), insert: vi.fn(), setBanned: vi.fn(), setPasswordHash: vi.fn() },
  auditCreate: vi.fn(),
  revokeAccess: vi.fn(),
}));
vi.mock("./deal-finder-admin.repository", () => ({ dealFinderAdminRepository: mocks.repo }));
vi.mock("../platform-admin/platform-admin-audit.repository", () => ({ platformAdminAuditRepository: { create: mocks.auditCreate } }));
vi.mock("../user/user-access.service", () => ({ userAccessService: { revokeAccess: mocks.revokeAccess } }));

import bcrypt from "bcryptjs";
import { dealFinderAdminService } from "./deal-finder-admin.service";

const actor = { userId: "admin-1", ipAddress: "1.2.3.4", userAgent: "UA" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auditCreate.mockResolvedValue({});
  mocks.revokeAccess.mockResolvedValue(2);
});

describe("list", () => {
  it("maps rows to the contract shape", async () => {
    mocks.repo.list.mockResolvedValue([
      { id: "d1", name: "Dana Finder", email: "d@x.test", banned: false, createdAt: new Date("2026-12-01T10:00:00Z"), lastActiveAt: null, postCount: 3 },
      { id: "d2", name: "Eli", email: "e@x.test", banned: true, createdAt: new Date("2026-12-02T10:00:00Z"), lastActiveAt: new Date("2026-12-03T10:00:00Z"), postCount: 0 },
    ]);
    expect(await dealFinderAdminService.list()).toEqual([
      { id: "d1", name: "Dana Finder", email: "d@x.test", banned: false, createdAt: "2026-12-01T10:00:00.000Z", lastActiveAt: null, postCount: 3 },
      { id: "d2", name: "Eli", email: "e@x.test", banned: true, createdAt: "2026-12-02T10:00:00.000Z", lastActiveAt: "2026-12-03T10:00:00.000Z", postCount: 0 },
    ]);
  });
});

describe("create", () => {
  it("bcrypt-hashes the password, lower-cases the email, inserts with no agency and audits (without the password)", async () => {
    mocks.repo.findByEmail.mockResolvedValue(null);
    mocks.repo.insert.mockImplementation(async (v: { id: string; name: string; email: string }) => ({ id: v.id, name: v.name, email: v.email }));
    const out = await dealFinderAdminService.create(actor, { firstName: " Dana ", lastName: "Finder", email: " Dana@X.test ", password: "correct-horse-battery" });
    expect(out).toEqual({ id: expect.any(String), name: "Dana Finder", email: "dana@x.test" });
    const values = mocks.repo.insert.mock.calls[0][0];
    expect(values.passwordHash).not.toContain("correct-horse");
    expect(await bcrypt.compare("correct-horse-battery", values.passwordHash)).toBe(true);
    expect(values).toMatchObject({ firstName: "Dana", lastName: "Finder", email: "dana@x.test" });
    const audit = mocks.auditCreate.mock.calls[0][0];
    expect(audit).toMatchObject({ actorUserId: "admin-1", action: "deal_finder.create", targetOrgId: null, targetUserId: out.id, ipAddress: "1.2.3.4" });
    expect(JSON.stringify(audit)).not.toContain("correct-horse");
  });

  it("409 when the email exists (lookup or a lost race on the unique index)", async () => {
    mocks.repo.findByEmail.mockResolvedValue({ id: "u1" });
    await expect(dealFinderAdminService.create(actor, { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.repo.insert).not.toHaveBeenCalled();

    mocks.repo.findByEmail.mockResolvedValue(null);
    mocks.repo.insert.mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" }));
    await expect(dealFinderAdminService.create(actor, { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("an audit failure never fails the creation", async () => {
    mocks.repo.findByEmail.mockResolvedValue(null);
    mocks.repo.insert.mockResolvedValue({ id: "d1", name: "A B", email: "a@x.test" });
    mocks.auditCreate.mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(dealFinderAdminService.create(actor, { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" })).resolves.toMatchObject({ id: "d1" });
  });
});

describe("deactivate / reactivate", () => {
  it("deactivate bans, revokes sessions and audits the reason", async () => {
    mocks.repo.setBanned.mockResolvedValue({ id: "d1" });
    await expect(dealFinderAdminService.deactivate(actor, "d1", "left the team")).resolves.toEqual({ id: "d1", banned: true });
    expect(mocks.repo.setBanned).toHaveBeenCalledWith("d1", true, "left the team");
    expect(mocks.revokeAccess).toHaveBeenCalledWith("d1");
    expect(mocks.auditCreate.mock.calls[0][0]).toMatchObject({ action: "deal_finder.deactivate", targetUserId: "d1", metadata: { reason: "left the team", sessionsDeleted: 2 } });
  });
  it("404 and no session revoke when the id is not a deal finder", async () => {
    mocks.repo.setBanned.mockResolvedValue(null);
    await expect(dealFinderAdminService.deactivate(actor, "staff-1")).rejects.toMatchObject({ statusCode: 404 });
    await expect(dealFinderAdminService.reactivate(actor, "staff-1")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.revokeAccess).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
  it("reactivate lifts the ban and audits", async () => {
    mocks.repo.setBanned.mockResolvedValue({ id: "d1" });
    await expect(dealFinderAdminService.reactivate(actor, "d1")).resolves.toEqual({ id: "d1", banned: false });
    expect(mocks.repo.setBanned).toHaveBeenCalledWith("d1", false, null);
    expect(mocks.auditCreate.mock.calls[0][0]).toMatchObject({ action: "deal_finder.reactivate" });
  });
});

describe("setPassword", () => {
  it("hashes, stores, revokes sessions and audits without the password", async () => {
    mocks.repo.setPasswordHash.mockResolvedValue({ id: "d1" });
    await expect(dealFinderAdminService.setPassword(actor, "d1", "a-brand-new-secret")).resolves.toEqual({ id: "d1" });
    const [id, hash] = mocks.repo.setPasswordHash.mock.calls[0];
    expect(id).toBe("d1");
    expect(await bcrypt.compare("a-brand-new-secret", hash)).toBe(true);
    expect(mocks.revokeAccess).toHaveBeenCalledWith("d1");
    expect(JSON.stringify(mocks.auditCreate.mock.calls[0][0])).not.toContain("a-brand-new-secret");
    expect(mocks.auditCreate.mock.calls[0][0]).toMatchObject({ action: "deal_finder.password_reset", targetUserId: "d1" });
  });
  it("404 for a non deal finder, and nothing is revoked", async () => {
    mocks.repo.setPasswordHash.mockResolvedValue(null);
    await expect(dealFinderAdminService.setPassword(actor, "staff-1", "a-brand-new-secret")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.revokeAccess).not.toHaveBeenCalled();
  });
});
