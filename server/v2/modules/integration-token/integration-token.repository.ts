import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { orgIntegrationTokens, organization } from "@shared/schema";
import type { InsertOrgIntegrationToken, OrgIntegrationTokenRow } from "@shared/schema";
import type { IntegrationTokenLookup } from "./integration-token.types";

export const integrationTokenRepository = {
  async insert(data: InsertOrgIntegrationToken): Promise<OrgIntegrationTokenRow> {
    const [row] = await db.insert(orgIntegrationTokens).values(data).returning();
    return row;
  },

  /** Every token of the agency and kind, newest first (revoked ones included, so staff see the history). */
  async listByOrg(orgId: string, kind: string): Promise<OrgIntegrationTokenRow[]> {
    return db
      .select()
      .from(orgIntegrationTokens)
      .where(and(eq(orgIntegrationTokens.orgId, orgId), eq(orgIntegrationTokens.kind, kind)))
      .orderBy(desc(orgIntegrationTokens.createdAt));
  },

  /** The token with this keyed hash, with its agency's active flag. Null when unknown. */
  async findByHash(tokenHash: string): Promise<IntegrationTokenLookup | null> {
    const [row] = await db
      .select({
        id: orgIntegrationTokens.id,
        orgId: orgIntegrationTokens.orgId,
        kind: orgIntegrationTokens.kind,
        tokenHash: orgIntegrationTokens.tokenHash,
        revokedAt: orgIntegrationTokens.revokedAt,
        orgIsActive: organization.isActive,
      })
      .from(orgIntegrationTokens)
      // Left join: the platform token has no agency.
      .leftJoin(organization, eq(organization.id, orgIntegrationTokens.orgId))
      .where(eq(orgIntegrationTokens.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  },

  /** Every platform token (no agency) of the kind, newest first, revoked ones included. */
  async listPlatform(kind: string): Promise<OrgIntegrationTokenRow[]> {
    return db
      .select()
      .from(orgIntegrationTokens)
      .where(and(isNull(orgIntegrationTokens.orgId), eq(orgIntegrationTokens.kind, kind)))
      .orderBy(desc(orgIntegrationTokens.createdAt));
  },

  /** A platform token by id (any state), or null. */
  async findPlatformById(id: string, kind: string): Promise<OrgIntegrationTokenRow | null> {
    const [row] = await db
      .select()
      .from(orgIntegrationTokens)
      .where(and(eq(orgIntegrationTokens.id, id), isNull(orgIntegrationTokens.orgId), eq(orgIntegrationTokens.kind, kind)))
      .limit(1);
    return row ?? null;
  },

  /** Revokes a still-live platform token. Returns false when there was nothing to revoke. */
  async revokePlatform(id: string, kind: string, userId: string | null): Promise<boolean> {
    const rows = await db
      .update(orgIntegrationTokens)
      .set({ revokedAt: sql`now()`, revokedBy: userId })
      .where(and(eq(orgIntegrationTokens.id, id), isNull(orgIntegrationTokens.orgId), eq(orgIntegrationTokens.kind, kind), isNull(orgIntegrationTokens.revokedAt)))
      .returning({ id: orgIntegrationTokens.id });
    return rows.length > 0;
  },

  /** Revokes a still-live token of this agency (kept in the list). Returns false when there was nothing to revoke. */
  async revoke(orgId: string, id: string, userId: string | null): Promise<boolean> {
    const rows = await db
      .update(orgIntegrationTokens)
      .set({ revokedAt: sql`now()`, revokedBy: userId })
      .where(and(eq(orgIntegrationTokens.id, id), eq(orgIntegrationTokens.orgId, orgId), isNull(orgIntegrationTokens.revokedAt)))
      .returning({ id: orgIntegrationTokens.id });
    return rows.length > 0;
  },

  /** Finds a token of this agency by id (any state), or null. */
  async findInOrg(orgId: string, id: string): Promise<OrgIntegrationTokenRow | null> {
    const [row] = await db
      .select()
      .from(orgIntegrationTokens)
      .where(and(eq(orgIntegrationTokens.id, id), eq(orgIntegrationTokens.orgId, orgId)))
      .limit(1);
    return row ?? null;
  },

  /** Stamps last_used_at, but only when the stored value is empty or at least a minute old (cross-process throttle). */
  async touchLastUsed(id: string): Promise<void> {
    await db
      .update(orgIntegrationTokens)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(orgIntegrationTokens.id, id),
          or(isNull(orgIntegrationTokens.lastUsedAt), sql`${orgIntegrationTokens.lastUsedAt} < now() - interval '1 minute'`),
        ),
      );
  },
};
