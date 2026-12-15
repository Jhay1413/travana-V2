import { and, count, desc, eq, gte, ilike, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { activityLog, organization, user, userOrgRoles } from "@shared/schema";
import { escapeLike } from "../../utils/escape-like";
import { maskEmail } from "../../utils/mask-email";
import type { ActivityInsert, ActivityListFilters, ActivityListRow } from "./activity-log.types";

/** Rows deleted per statement by the retention purge. */
export const PURGE_BATCH_SIZE = 5000;

function conditions(filters: ActivityListFilters): SQL | undefined {
  const conds: SQL[] = [];
  if (filters.orgId) conds.push(eq(activityLog.orgId, filters.orgId));
  if (filters.from) conds.push(gte(activityLog.createdAt, filters.from));
  if (filters.to) conds.push(lt(activityLog.createdAt, filters.to));
  if (filters.actions && filters.actions.length > 0) conds.push(inArray(activityLog.action, filters.actions));
  if (filters.actorId) conds.push(eq(activityLog.actorUserId, filters.actorId));
  if (filters.entityType) conds.push(eq(activityLog.entityType, filters.entityType));
  if (filters.q) {
    const pattern = `%${escapeLike(filters.q)}%`;
    const text = or(ilike(activityLog.summary, pattern), ilike(activityLog.entityLabel, pattern));
    if (text) conds.push(text);
  }
  return conds.length > 0 ? and(...conds) : undefined;
}

export const activityLogRepository = {
  async insert(row: ActivityInsert): Promise<void> {
    await db.insert(activityLog).values(row);
  },

  async insertMany(rows: ActivityInsert[]): Promise<void> {
    if (rows.length === 0) return;
    await db.insert(activityLog).values(rows);
  },

  /** Newest first. Joined to the agency name so the platform view can show it. */
  async list(filters: ActivityListFilters): Promise<ActivityListRow[]> {
    const rows = await db
      .select({
        id: activityLog.id,
        orgId: activityLog.orgId,
        orgName: organization.name,
        actorUserId: activityLog.actorUserId,
        actorName: activityLog.actorName,
        impersonatedBy: activityLog.impersonatedBy,
        action: activityLog.action,
        entityType: activityLog.entityType,
        entityId: activityLog.entityId,
        entityLabel: activityLog.entityLabel,
        summary: activityLog.summary,
        metadata: activityLog.metadata,
        createdAt: activityLog.createdAt,
      })
      .from(activityLog)
      .leftJoin(organization, eq(organization.id, activityLog.orgId))
      .where(conditions(filters))
      .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
      .limit(filters.limit)
      .offset(filters.offset);
    return rows.map((r) => ({ ...r, metadata: (r.metadata ?? null) as Record<string, unknown> | null }));
  },

  async count(filters: ActivityListFilters): Promise<number> {
    const [row] = await db.select({ n: count() }).from(activityLog).where(conditions(filters));
    return Number(row?.n ?? 0);
  },

  /** Distinct people who appear in the log (for the person filter). orgId null = every agency. */
  async distinctActors(orgId: string | null): Promise<{ id: string; name: string }[]> {
    const rows = await db
      .selectDistinct({ id: activityLog.actorUserId, name: activityLog.actorName })
      .from(activityLog)
      .where(and(isNotNull(activityLog.actorUserId), orgId ? eq(activityLog.orgId, orgId) : undefined));
    const byId = new Map<string, string>();
    for (const r of rows) if (r.id && !byId.has(r.id)) byId.set(r.id, r.name ?? r.id);
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  },

  async distinctEntityTypes(orgId: string | null): Promise<string[]> {
    const rows = await db
      .selectDistinct({ t: activityLog.entityType })
      .from(activityLog)
      .where(and(isNotNull(activityLog.entityType), orgId ? eq(activityLog.orgId, orgId) : undefined));
    return rows.map((r) => r.t).filter((t): t is string => Boolean(t)).sort();
  },

  /**
   * Deletes every row created before `cutoff`, `batchSize` rows per statement so one huge delete never holds locks
   * or bloats the WAL; returns how many went (counted, not read back).
   */
  async deleteOlderThan(cutoff: Date, batchSize = PURGE_BATCH_SIZE): Promise<number> {
    let total = 0;
    for (;;) {
      const oldest = db.select({ id: activityLog.id }).from(activityLog).where(lt(activityLog.createdAt, cutoff)).limit(batchSize);
      const result = await db.delete(activityLog).where(inArray(activityLog.id, oldest));
      const deleted = result.rowCount ?? 0;
      total += deleted;
      if (deleted < batchSize) return total;
    }
  },

  async findUserName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
    // A user with no name shows as a masked address, never the whole email.
    return row ? row.name || (row.email ? maskEmail(row.email) : null) : null;
  },

  /** The agencies a user belongs to: their home org plus every org they hold a role in. */
  async findUserOrgIds(userId: string): Promise<string[]> {
    const [home] = await db.select({ orgId: user.orgId }).from(user).where(eq(user.id, userId)).limit(1);
    const roles = await db.selectDistinct({ orgId: userOrgRoles.orgId }).from(userOrgRoles).where(eq(userOrgRoles.userId, userId));
    const ids = new Set<string>();
    if (home?.orgId) ids.add(home.orgId);
    for (const r of roles) ids.add(r.orgId);
    return [...ids];
  },

  async findUserIdByEmail(email: string): Promise<string | null> {
    const [row] = await db.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${email.toLowerCase()}`).limit(1);
    return row?.id ?? null;
  },
};
