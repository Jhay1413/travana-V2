import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { INTEGRATION_TOKEN_KIND_ISELL_CHECK, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM, type IntegrationTokenKind, type OrgIntegrationTokenRow } from "@shared/schema";
import { ORG_SUSPENDED_BLOCK, isOrgSuspendedFor } from "../../middlewares/auth/account-standing";
import { AppError } from "../../utils/error-handler";
import { deriveSubkey } from "../../utils/encryption";
import type { RequestActor } from "../../utils/request-actor";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { recordPlatformAudit } from "../platform-admin/platform-admin-audit.service";
import { integrationTokenRepository } from "./integration-token.repository";
import type { AuthenticatedIntegrationToken, CreatedIntegrationToken, IntegrationTokenSummary } from "./integration-token.types";

/** Purpose string of the HMAC subkey: a leaked token hash key can never decrypt anything else. */
export const INTEGRATION_TOKEN_KEY_PURPOSE = "integration-token";

/** trv_<8 hex>_<64 hex>. Hex only, so the two underscores are the only separators. */
export const INTEGRATION_TOKEN_PATTERN = /^trv_([0-9a-f]{8})_[0-9a-f]{64}$/;

export const NAME_MAX = 80;

/** Keyed hash of a full token, lower-case hex. Deterministic, so the database can look it up. */
export function hashIntegrationToken(token: string): string {
  return createHmac("sha256", deriveSubkey(INTEGRATION_TOKEN_KEY_PURPOSE)).update(token).digest("hex");
}

/** A new random token and its non-secret prefix. */
export function generateIntegrationToken(): { token: string; prefix: string } {
  const prefix = randomBytes(4).toString("hex");
  const secret = randomBytes(32).toString("hex");
  return { token: `trv_${prefix}_${secret}`, prefix };
}

/** The Bearer value of an Authorization header, or null when it is missing or not "Bearer <something>". */
export function bearerOf(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

function toSummary(row: OrgIntegrationTokenRow): IntegrationTokenSummary {
  return {
    id: row.id,
    kind: row.kind as IntegrationTokenKind,
    name: row.name,
    prefix: row.tokenPrefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

/** Tokens stamped in the last minute by this process: spares the database a write on every request. */
const lastTouched = new Map<string, number>();
const TOUCH_INTERVAL_MS = 60_000;

/** Test hook. */
export function resetTokenTouchThrottle(): void {
  lastTouched.clear();
}

function touch(id: string, nowMs: number): void {
  const last = lastTouched.get(id);
  if (last !== undefined && nowMs - last < TOUCH_INTERVAL_MS) return;
  if (lastTouched.size > 5_000) lastTouched.clear();
  lastTouched.set(id, nowMs);
  // Best effort: a failed stamp must never fail the machine request.
  integrationTokenRepository.touchLastUsed(id).catch((err: unknown) => {
    console.warn("[integration-token] last_used_at update failed:", err instanceof Error ? err.message : err);
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export const integrationTokenService = {
  /** Owner creates a token for their own agency. The full token is in this reply only. */
  async create(scope: Scope, name: string, kind: typeof INTEGRATION_TOKEN_KIND_ISELL_CHECK = INTEGRATION_TOKEN_KIND_ISELL_CHECK): Promise<CreatedIntegrationToken> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const cleaned = name.trim();
    if (!cleaned || cleaned.length > NAME_MAX) throw new AppError(`Name must be 1 to ${NAME_MAX} characters`, 400);
    const { token, prefix } = generateIntegrationToken();
    const row = await integrationTokenRepository.insert({
      orgId: scope.orgId,
      kind,
      name: cleaned,
      tokenHash: hashIntegrationToken(token),
      tokenPrefix: prefix,
      createdBy: scope.userId,
    });
    // The log gets the name and short prefix only, never the token.
    activityLogService.recordEntity(scope, "isell.token.create", { type: "integration-token", id: row.id, label: cleaned }, { metadata: { kind } });
    return { ...toSummary(row), token };
  },

  async list(scope: Scope, kind: typeof INTEGRATION_TOKEN_KIND_ISELL_CHECK = INTEGRATION_TOKEN_KIND_ISELL_CHECK): Promise<IntegrationTokenSummary[]> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    return (await integrationTokenRepository.listByOrg(scope.orgId, kind)).map(toSummary);
  },

  /** Revokes a token of the caller's agency; another agency's id reads as not found. Revoking twice is a 404 too. */
  async revoke(scope: Scope, id: string): Promise<IntegrationTokenSummary> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const existing = await integrationTokenRepository.findInOrg(scope.orgId, id);
    if (!existing) throw new AppError("Token not found", 404);
    if (!existing.revokedAt) {
      const done = await integrationTokenRepository.revoke(scope.orgId, id, scope.userId);
      if (!done) throw new AppError("Token not found", 404);
      activityLogService.recordEntity(scope, "isell.token.revoke", { type: "integration-token", id, label: existing.name }, { metadata: { kind: existing.kind } });
    }
    const after = await integrationTokenRepository.findInOrg(scope.orgId, id);
    if (!after) throw new AppError("Token not found", 404);
    return toSummary(after);
  },

  /**
   * Resolves a Bearer value to its agency. One generic 401 for every kind of bad token (none, malformed, unknown, wrong
   * kind, revoked): the reply never says which. A suspended or inactive agency is a 403 with the account-standing code.
   */
  async authenticate(rawToken: string | null, kinds: IntegrationTokenKind | IntegrationTokenKind[], nowMs: number = Date.now()): Promise<AuthenticatedIntegrationToken> {
    const unauthorized = (): AppError => new AppError("Unauthorized", 401);
    const accepted = Array.isArray(kinds) ? kinds : [kinds];
    if (!rawToken || !INTEGRATION_TOKEN_PATTERN.test(rawToken)) throw unauthorized();
    const hash = hashIntegrationToken(rawToken);
    const row = await integrationTokenRepository.findByHash(hash);
    if (!row || !constantTimeEqual(row.tokenHash, hash) || row.revokedAt) throw unauthorized();
    const kind = accepted.find((k) => k === row.kind);
    if (!kind) throw unauthorized();
    // An agency token always has its agency; the platform token never does (the schema enforces it, this is the belt).
    if ((kind === INTEGRATION_TOKEN_KIND_ISELL_PLATFORM) !== (row.orgId === null)) throw unauthorized();
    if (row.orgId !== null && isOrgSuspendedFor({ role: null }, row.orgIsActive)) throw new AppError(ORG_SUSPENDED_BLOCK.message, 403, true, ORG_SUSPENDED_BLOCK.code);
    touch(row.id, nowMs);
    return { id: row.id, orgId: row.orgId, kind };
  },

  /** Super Admin creates the platform Grok Bot's token (no agency). The full token is in this reply only. */
  async createPlatform(actor: RequestActor, name: string): Promise<CreatedIntegrationToken> {
    const cleaned = name.trim();
    if (!cleaned || cleaned.length > NAME_MAX) throw new AppError(`Name must be 1 to ${NAME_MAX} characters`, 400);
    const { token, prefix } = generateIntegrationToken();
    const row = await integrationTokenRepository.insert({
      orgId: null,
      kind: INTEGRATION_TOKEN_KIND_ISELL_PLATFORM,
      name: cleaned,
      tokenHash: hashIntegrationToken(token),
      tokenPrefix: prefix,
      createdBy: actor.userId,
    });
    // The audit row gets the name and short prefix only, never the token.
    await recordPlatformAudit(actor, "isell.platform_token.create", null, { tokenId: row.id, name: cleaned, prefix });
    return { ...toSummary(row), token };
  },

  async listPlatform(): Promise<IntegrationTokenSummary[]> {
    return (await integrationTokenRepository.listPlatform(INTEGRATION_TOKEN_KIND_ISELL_PLATFORM)).map(toSummary);
  },

  /** Revokes a platform token. An agency token or an unknown id reads as not found; revoking twice is harmless. */
  async revokePlatform(actor: RequestActor, id: string): Promise<IntegrationTokenSummary> {
    const existing = await integrationTokenRepository.findPlatformById(id, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM);
    if (!existing) throw new AppError("Token not found", 404);
    if (!existing.revokedAt) {
      const done = await integrationTokenRepository.revokePlatform(id, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM, actor.userId);
      if (done) await recordPlatformAudit(actor, "isell.platform_token.revoke", null, { tokenId: id, name: existing.name, prefix: existing.tokenPrefix });
    }
    const after = await integrationTokenRepository.findPlatformById(id, INTEGRATION_TOKEN_KIND_ISELL_PLATFORM);
    if (!after) throw new AppError("Token not found", 404);
    return toSummary(after);
  },
};
