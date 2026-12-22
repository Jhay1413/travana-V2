import { and, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { notifications, orgIsellSettings, organization, plans, user } from "@shared/schema";
import type { InsertOrgIsellSettings, OrgIsellSettingsRow } from "@shared/schema";

/** The columns a change may set. The agency and the creation time are never part of a patch. */
export type IsellSettingsPatch = Partial<Omit<InsertOrgIsellSettings, "orgId" | "createdAt" | "updatedAt">>;

export const isellSettingsRepository = {
  async findByOrg(orgId: string): Promise<OrgIsellSettingsRow | null> {
    const [row] = await db.select().from(orgIsellSettings).where(eq(orgIsellSettings.orgId, orgId)).limit(1);
    return row ?? null;
  },

  /** The settings that name this vault entry (the label is unique), or null. */
  async findByVaultLabel(vaultLabel: string): Promise<OrgIsellSettingsRow | null> {
    // Case-insensitive, like the unique index.
    const [row] = await db.select().from(orgIsellSettings).where(sql`lower(${orgIsellSettings.vaultLabel}) = lower(${vaultLabel})`).limit(1);
    return row ?? null;
  },

  /** Another agency that already uses this vault entry name, or null. */
  async findLabelOwnerOtherThan(orgId: string, vaultLabel: string): Promise<{ orgId: string } | null> {
    const [row] = await db
      .select({ orgId: orgIsellSettings.orgId })
      .from(orgIsellSettings)
      .where(and(sql`lower(${orgIsellSettings.vaultLabel}) = lower(${vaultLabel})`, ne(orgIsellSettings.orgId, orgId)))
      .limit(1);
    return row ?? null;
  },

  /** Creates the row or applies the patch to it. `mode` must be in the patch whenever the row may not exist yet. */
  async upsert(orgId: string, patch: IsellSettingsPatch): Promise<OrgIsellSettingsRow> {
    const [row] = await db
      .insert(orgIsellSettings)
      .values({ orgId, ...patch })
      .onConflictDoUpdate({ target: orgIsellSettings.orgId, set: { ...patch, updatedAt: sql`now()` } })
      .returning();
    return row;
  },

  /** The display name of a user (who saved the login), or null. */
  async findUserName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.name ?? null;
  },

  /**
   * Saves (or clears) the reader's session ONLY while the saved login is still the one the session was made with
   * (credentials_set_at unchanged). A session of a replaced or removed login is never written. Returns whether it was saved.
   */
  async updateSessionIfUnchanged(
    orgId: string,
    credentialsSetAt: Date | null,
    patch: { sessionEnc: string | null; sessionExpiresAt: Date | null; lastLoginOkAt?: Date },
  ): Promise<boolean> {
    const same = credentialsSetAt === null ? isNull(orgIsellSettings.credentialsSetAt) : eq(orgIsellSettings.credentialsSetAt, credentialsSetAt);
    const rows = await db
      .update(orgIsellSettings)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(and(eq(orgIsellSettings.orgId, orgId), same))
      .returning({ orgId: orgIsellSettings.orgId });
    return rows.length > 0;
  },

  /**
   * Legacy rows left in "awaiting_confirm" (from when a Super Admin had to approve the trading name) become connected and
   * confirmed, but only when a trading name was learnt. Idempotent; called after a successful read, never at start-up.
   */
  async healLegacyAwaiting(orgId: string, now: Date): Promise<boolean> {
    const rows = await db
      .update(orgIsellSettings)
      .set({ platformStatus: "connected", tradingNameConfirmedAt: now, connectedAt: now, updatedAt: sql`now()` })
      .where(and(eq(orgIsellSettings.orgId, orgId), eq(orgIsellSettings.platformStatus, "awaiting_confirm"), isNotNull(orgIsellSettings.tradingNameExpected)))
      .returning({ orgId: orgIsellSettings.orgId });
    return rows.length > 0;
  },

  /** The agency's name, or null when it does not exist. */
  async findOrgName(orgId: string): Promise<{ name: string; isActive: boolean } | null> {
    const [row] = await db.select({ name: organization.name, isActive: organization.isActive }).from(organization).where(eq(organization.id, orgId)).limit(1);
    return row ? { name: row.name, isActive: row.isActive !== false } : null;
  },

  /** True when this user already has an iSell-paused notification with exactly this title and message since `since`. */
  async hasRecentPausedNotice(userId: string, title: string, message: string, since: Date): Promise<boolean> {
    const [row] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.type, "isell_paused"), eq(notifications.title, title), eq(notifications.message, message), gt(notifications.createdAt, since)))
      .limit(1);
    return Boolean(row);
  },

  /** plans.features of the agency's plan (null when the agency or its plan is unknown: nothing is switched off then). */
  async findPlanFeatures(orgId: string): Promise<Record<string, unknown> | null> {
    const [row] = await db
      .select({ features: plans.features })
      .from(organization)
      .innerJoin(plans, eq(plans.code, organization.plan))
      .where(eq(organization.id, orgId))
      .limit(1);
    return (row?.features as Record<string, unknown> | null | undefined) ?? null;
  },

  /** The agency's owners (org_admin), who are told when the connection pauses. */
  async listOwnerUserIds(orgId: string): Promise<string[]> {
    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.orgId, orgId), eq(user.orgRole, "org_admin"), sql`${user.banned} IS NOT TRUE`));
    return rows.map((r) => r.id);
  },

  /** Super Admins, who are told too. */
  async listPlatformAdminUserIds(): Promise<string[]> {
    const rows = await db.select({ id: user.id }).from(user).where(and(eq(user.role, "platform_admin"), sql`${user.banned} IS NOT TRUE`));
    return rows.map((r) => r.id);
  },
};
