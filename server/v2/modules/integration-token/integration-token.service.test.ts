import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { insert: vi.fn(), listByOrg: vi.fn(), findByHash: vi.fn(), revoke: vi.fn(), findInOrg: vi.fn(), touchLastUsed: vi.fn() },
  recordEntity: vi.fn(),
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.recordEntity } }));
vi.mock("./integration-token.repository", () => ({ integrationTokenRepository: mocks.repo }));

import {
  INTEGRATION_TOKEN_PATTERN,
  bearerOf,
  generateIntegrationToken,
  hashIntegrationToken,
  integrationTokenService,
  resetTokenTouchThrottle,
} from "./integration-token.service";
import type { Scope } from "../../utils/scope";

const original = process.env.EMAIL_ENCRYPTION_KEY;
beforeEach(() => {
  process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
  vi.clearAllMocks();
  resetTokenTouchThrottle();
  mocks.repo.touchLastUsed.mockResolvedValue(undefined);
});
afterEach(() => {
  if (original === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
  else process.env.EMAIL_ENCRYPTION_KEY = original;
});

const scope = (over: Partial<Scope> = {}): Scope =>
  ({ orgId: "org-1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1", branchType: null, ownsHomeworkerBranch: false, ...over }) as Scope;

function lookupFor(token: string, over: Record<string, unknown> = {}) {
  return { id: "t1", orgId: "org-1", kind: "isell_check", tokenHash: hashIntegrationToken(token), revokedAt: null, orgIsActive: true, ...over };
}

describe("token format and hashing", () => {
  it("generates trv_<8 hex>_<64 hex> tokens that are unique", () => {
    const a = generateIntegrationToken();
    const b = generateIntegrationToken();
    expect(a.token).toMatch(INTEGRATION_TOKEN_PATTERN);
    expect(a.token.startsWith(`trv_${a.prefix}_`)).toBe(true);
    expect(a.token).not.toBe(b.token);
  });

  it("hashes with a keyed HMAC: deterministic, 64 hex, different per token and per server secret, never the token", () => {
    const { token } = generateIntegrationToken();
    const h = hashIntegrationToken(token);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIntegrationToken(token)).toBe(h);
    expect(h).not.toContain(token.slice(-16));
    expect(hashIntegrationToken(generateIntegrationToken().token)).not.toBe(h);
    process.env.EMAIL_ENCRYPTION_KEY = "another-secret";
    expect(hashIntegrationToken(token)).not.toBe(h);
  });

  it("reads the Bearer value only from a well formed Authorization header", () => {
    expect(bearerOf("Bearer abc")).toBe("abc");
    expect(bearerOf("bearer abc")).toBe("abc");
    expect(bearerOf(undefined)).toBeNull();
    expect(bearerOf("Basic abc")).toBeNull();
    expect(bearerOf("Bearer")).toBeNull();
    expect(bearerOf("Bearer a b")).toBeNull();
  });
});

describe("create / list / revoke", () => {
  it("create stores only the hash and prefix for the caller's agency and returns the full token once", async () => {
    mocks.repo.insert.mockImplementation(async (d: Record<string, unknown>) => ({ id: "t1", createdAt: new Date("2026-12-18T10:00:00Z"), lastUsedAt: null, revokedAt: null, ...d }));
    const out = await integrationTokenService.create(scope(), "  Grok Bot  ");
    const stored = mocks.repo.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(stored).toMatchObject({ orgId: "org-1", kind: "isell_check", name: "Grok Bot", createdBy: "u1", tokenPrefix: out.prefix });
    expect(stored.tokenHash).toBe(hashIntegrationToken(out.token));
    expect(JSON.stringify(stored)).not.toContain(out.token);
    expect(out.token).toMatch(INTEGRATION_TOKEN_PATTERN);
    // Audited by name, never with the token.
    expect(mocks.recordEntity).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "isell.token.create", expect.objectContaining({ label: "Grok Bot" }), expect.anything());
    expect(JSON.stringify(mocks.recordEntity.mock.calls)).not.toContain(out.token);
  });

  it("create refuses an empty or too long name and a caller with no agency", async () => {
    await expect(integrationTokenService.create(scope(), "   ")).rejects.toMatchObject({ statusCode: 400 });
    await expect(integrationTokenService.create(scope(), "x".repeat(81))).rejects.toMatchObject({ statusCode: 400 });
    await expect(integrationTokenService.create(scope({ orgId: "" }), "Grok")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.insert).not.toHaveBeenCalled();
  });

  it("list never exposes the hash or the secret", async () => {
    mocks.repo.listByOrg.mockResolvedValue([
      { id: "t1", kind: "isell_check", name: "Grok", tokenHash: "h".repeat(64), tokenPrefix: "ab12cd34", createdAt: new Date("2026-12-18T10:00:00Z"), lastUsedAt: null, revokedAt: new Date("2026-12-19T10:00:00Z") },
    ]);
    const out = await integrationTokenService.list(scope());
    expect(mocks.repo.listByOrg).toHaveBeenCalledWith("org-1", "isell_check");
    expect(out).toEqual([{ id: "t1", kind: "isell_check", name: "Grok", prefix: "ab12cd34", createdAt: "2026-12-18T10:00:00.000Z", lastUsedAt: null, revokedAt: "2026-12-19T10:00:00.000Z" }]);
    expect(JSON.stringify(out)).not.toContain("hhhh");
  });

  it("revoke is bound to the caller's agency: another agency's token is a 404", async () => {
    mocks.repo.findInOrg.mockResolvedValue(null);
    await expect(integrationTokenService.revoke(scope(), "t9")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.findInOrg).toHaveBeenCalledWith("org-1", "t9");
    expect(mocks.repo.revoke).not.toHaveBeenCalled();
  });

  it("revoke revokes a live token with the actor and returns it revoked", async () => {
    const live = { id: "t1", kind: "isell_check", name: "G", tokenPrefix: "ab12cd34", createdAt: new Date(), lastUsedAt: null, revokedAt: null };
    mocks.repo.findInOrg.mockResolvedValueOnce(live).mockResolvedValueOnce({ ...live, revokedAt: new Date("2026-12-19T00:00:00Z") });
    mocks.repo.revoke.mockResolvedValue(true);
    const out = await integrationTokenService.revoke(scope(), "t1");
    expect(mocks.repo.revoke).toHaveBeenCalledWith("org-1", "t1", "u1");
    expect(out.revokedAt).toBe("2026-12-19T00:00:00.000Z");
    expect(mocks.recordEntity).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "isell.token.revoke", expect.objectContaining({ id: "t1" }), expect.anything());
  });
});

describe("authenticate", () => {
  it.each([[null], [""], ["nope"], ["trv_short_token"], ["Bearer trv_x"], ["trv_ab12cd34_" + "G".repeat(64)]])("a missing or malformed token (%s) is a 401 without touching the database", async (raw) => {
    await expect(integrationTokenService.authenticate(raw, "isell_check")).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.repo.findByHash).not.toHaveBeenCalled();
  });

  it("an unknown token is a 401", async () => {
    mocks.repo.findByHash.mockResolvedValue(null);
    const { token } = generateIntegrationToken();
    await expect(integrationTokenService.authenticate(token, "isell_check")).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.repo.findByHash).toHaveBeenCalledWith(hashIntegrationToken(token));
  });

  it("a revoked token is a 401", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token, { revokedAt: new Date() }));
    await expect(integrationTokenService.authenticate(token, "isell_check")).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.repo.touchLastUsed).not.toHaveBeenCalled();
  });

  it("a token of another kind is a 401", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token, { kind: "something_else" }));
    await expect(integrationTokenService.authenticate(token, "isell_check")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("a suspended or inactive agency is a 403 with the account-standing code", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token, { orgIsActive: false }));
    await expect(integrationTokenService.authenticate(token, "isell_check")).rejects.toMatchObject({ statusCode: 403, code: "ORG_SUSPENDED" });
    expect(mocks.repo.touchLastUsed).not.toHaveBeenCalled();
  });

  it("a good token resolves to ITS agency (org binding comes from the token row, never the request)", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token, { id: "t7", orgId: "org-77" }));
    await expect(integrationTokenService.authenticate(token, "isell_check")).resolves.toEqual({ id: "t7", orgId: "org-77", kind: "isell_check" });
  });

  it("stamps last_used_at at most once a minute per token", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token));
    await integrationTokenService.authenticate(token, "isell_check", 1_000_000);
    await integrationTokenService.authenticate(token, "isell_check", 1_030_000);
    expect(mocks.repo.touchLastUsed).toHaveBeenCalledTimes(1);
    await integrationTokenService.authenticate(token, "isell_check", 1_061_000);
    expect(mocks.repo.touchLastUsed).toHaveBeenCalledTimes(2);
  });

  it("a failing last_used_at update never fails the request", async () => {
    const { token } = generateIntegrationToken();
    mocks.repo.findByHash.mockResolvedValue(lookupFor(token));
    mocks.repo.touchLastUsed.mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(integrationTokenService.authenticate(token, "isell_check")).resolves.toMatchObject({ id: "t1" });
  });
});
