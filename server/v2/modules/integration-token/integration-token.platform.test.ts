import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: {
    insert: vi.fn(),
    findByHash: vi.fn(),
    touchLastUsed: vi.fn(),
    listPlatform: vi.fn(),
    findPlatformById: vi.fn(),
    revokePlatform: vi.fn(),
  },
  audit: vi.fn(),
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));
vi.mock("./integration-token.repository", () => ({ integrationTokenRepository: mocks.repo }));
vi.mock("../platform-admin/platform-admin-audit.service", () => ({ recordPlatformAudit: mocks.audit }));

import { INTEGRATION_TOKEN_PATTERN, generateIntegrationToken, hashIntegrationToken, integrationTokenService, resetTokenTouchThrottle } from "./integration-token.service";
import type { RequestActor } from "../../utils/request-actor";

const original = process.env.EMAIL_ENCRYPTION_KEY;
beforeEach(() => {
  process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
  vi.resetAllMocks();
  resetTokenTouchThrottle();
  mocks.repo.touchLastUsed.mockResolvedValue(undefined);
  mocks.audit.mockResolvedValue(undefined);
});
afterEach(() => {
  if (original === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
  else process.env.EMAIL_ENCRYPTION_KEY = original;
});

const actor: RequestActor = { userId: "admin-1", ipAddress: "203.0.113.1", userAgent: "test", impersonating: false };
const lookup = (token: string, over: Record<string, unknown> = {}) => ({ id: "t1", orgId: "org-1", kind: "isell_check", tokenHash: hashIntegrationToken(token), revokedAt: null, orgIsActive: true, ...over });
const platformLookup = (token: string, over: Record<string, unknown> = {}) => lookup(token, { id: "p1", orgId: null, kind: "isell_platform", orgIsActive: null, ...over });
const BOTH = ["isell_check", "isell_platform"] as const;

describe("token kind isolation", () => {
  it("an agency token is refused where only the platform kind is accepted (and the reverse)", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookup(token));
    await expect(integrationTokenService.authenticate(token, "isell_platform")).rejects.toMatchObject({ statusCode: 401 });
    mocks.repo.findByHash.mockResolvedValue(platformLookup(token));
    await expect(integrationTokenService.authenticate(token, "isell_check")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("a router that accepts both kinds resolves each token to ITS kind: the platform token has no agency", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(platformLookup(token));
    await expect(integrationTokenService.authenticate(token, [...BOTH])).resolves.toEqual({ id: "p1", orgId: null, kind: "isell_platform" });
    mocks.repo.findByHash.mockResolvedValue(lookup(token));
    await expect(integrationTokenService.authenticate(token, [...BOTH])).resolves.toEqual({ id: "t1", orgId: "org-1", kind: "isell_check" });
  });

  it("an inconsistent row (platform kind with an agency, or agency kind without one) is a 401", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(platformLookup(token, { orgId: "org-1" }));
    await expect(integrationTokenService.authenticate(token, [...BOTH])).rejects.toMatchObject({ statusCode: 401 });
    mocks.repo.findByHash.mockResolvedValue(lookup(token, { orgId: null }));
    await expect(integrationTokenService.authenticate(token, [...BOTH])).rejects.toMatchObject({ statusCode: 401 });
  });

  it("a revoked platform token is a 401, and a platform token is never an 'inactive agency' 403", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(platformLookup(token, { revokedAt: new Date() }));
    await expect(integrationTokenService.authenticate(token, "isell_platform")).rejects.toMatchObject({ statusCode: 401 });
    mocks.repo.findByHash.mockResolvedValue(platformLookup(token, { orgIsActive: false }));
    await expect(integrationTokenService.authenticate(token, "isell_platform")).resolves.toMatchObject({ kind: "isell_platform" });
  });
});

describe("platform tokens (Super Admin)", () => {
  const row = { id: "p1", kind: "isell_platform", name: "Grok Bot", tokenPrefix: "ab12cd34", createdAt: new Date("2026-12-18T10:00:00Z"), lastUsedAt: null, revokedAt: null };

  it("create stores a token with NO agency, hashed, made by the acting Super Admin; the full token is in the reply only", async () => {
    mocks.repo.insert.mockResolvedValue(row);
    const out = await integrationTokenService.createPlatform(actor, "  Grok Bot  ");
    const stored = mocks.repo.insert.mock.calls[0][0];
    expect(stored).toMatchObject({ orgId: null, kind: "isell_platform", name: "Grok Bot", createdBy: "admin-1" });
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(out.token).toMatch(INTEGRATION_TOKEN_PATTERN);
    expect(hashIntegrationToken(out.token)).toBe(stored.tokenHash);
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(out.token);
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.platform_token.create", null, expect.objectContaining({ tokenId: "p1", name: "Grok Bot" }));
  });

  it("create refuses a blank or over-long name", async () => {
    await expect(integrationTokenService.createPlatform(actor, "   ")).rejects.toMatchObject({ statusCode: 400 });
    await expect(integrationTokenService.createPlatform(actor, "x".repeat(81))).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.insert).not.toHaveBeenCalled();
  });

  it("list returns summaries without a secret or a hash", async () => {
    mocks.repo.listPlatform.mockResolvedValue([{ ...row, tokenHash: "h".repeat(64), orgId: null }]);
    const list = await integrationTokenService.listPlatform();
    expect(list).toEqual([{ id: "p1", kind: "isell_platform", name: "Grok Bot", prefix: "ab12cd34", createdAt: "2026-12-18T10:00:00.000Z", lastUsedAt: null, revokedAt: null }]);
    expect(JSON.stringify(list)).not.toContain("tokenHash");
  });

  it("revoke audits once, only a platform token can be revoked here (an agency token or unknown id is a 404)", async () => {
    mocks.repo.findPlatformById.mockResolvedValueOnce(null);
    await expect(integrationTokenService.revokePlatform(actor, "t-agency")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.revokePlatform).not.toHaveBeenCalled();

    mocks.repo.findPlatformById.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, revokedAt: new Date("2026-12-19T00:00:00Z") });
    mocks.repo.revokePlatform.mockResolvedValue(true);
    const out = await integrationTokenService.revokePlatform(actor, "p1");
    expect(mocks.repo.revokePlatform).toHaveBeenCalledWith("p1", "isell_platform", "admin-1");
    expect(out.revokedAt).toBe("2026-12-19T00:00:00.000Z");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.platform_token.revoke", null, expect.objectContaining({ tokenId: "p1" }));
  });

  it("revoking an already revoked token changes and audits nothing", async () => {
    const done = { ...row, revokedAt: new Date("2026-12-19T00:00:00Z") };
    mocks.repo.findPlatformById.mockResolvedValue(done);
    await integrationTokenService.revokePlatform(actor, "p1");
    expect(mocks.repo.revokePlatform).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
