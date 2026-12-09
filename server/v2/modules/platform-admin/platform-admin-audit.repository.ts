import { db } from '../../config/database';
import { adminAuditLog, user, type AdminAuditLog, type InsertAdminAuditLog } from '@shared/schema';
import { and, desc, eq, like, or } from 'drizzle-orm';
import { escapeLike } from '../../utils/escape-like';

export interface AuditFilters {
  actorId?: string;
  orgId?:   string;
  action?:  string;
  limit:    number;
  offset:   number;
}

/**
 * An entry ending in '.' is a prefix (matched with LIKE, wildcards escaped); any other entry is an
 * exact action name, so 'homeworker.archive' never matches 'homeworker.archive.something'.
 */
export function actionMatcher(entry: string): { kind: 'prefix' | 'exact'; value: string } {
  return entry.endsWith('.')
    ? { kind: 'prefix', value: `${escapeLike(entry)}%` }
    : { kind: 'exact', value: entry };
}

export interface OrgAuditHistoryRow {
  id:           string;
  action:       string;
  createdAt:    Date;
  targetUserId: string | null;
  metadata:     unknown;
  actorName:    string;
}

export const platformAdminAuditRepository = {
  async create(entry: InsertAdminAuditLog): Promise<AdminAuditLog> {
    const [row] = await db.insert(adminAuditLog).values(entry).returning();
    return row;
  },

  async findAll(filters: AuditFilters): Promise<AdminAuditLog[]> {
    const conds = [
      filters.actorId ? eq(adminAuditLog.actorUserId, filters.actorId)   : undefined,
      filters.orgId   ? eq(adminAuditLog.targetOrgId, filters.orgId)     : undefined,
      filters.action  ? eq(adminAuditLog.action,      filters.action)    : undefined,
    ].filter((x): x is NonNullable<typeof x> => x !== undefined);

    const base = db.select().from(adminAuditLog);
    const filtered = conds.length ? base.where(and(...conds)) : base;

    return filtered
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(filters.limit)
      .offset(filters.offset);
  },

  /**
   * Newest-first audit rows for one organisation whose action matches an entry (or any of several,
   * in one query), with the actor's name. Entries ending in '.' are prefixes; others are exact actions.
   */
  async findOrgHistory(orgId: string, prefix: string | string[], limit: number): Promise<OrgAuditHistoryRow[]> {
    const prefixes = Array.isArray(prefix) ? prefix : [prefix];
    if (prefixes.length === 0) return [];
    const actionMatch = or(...prefixes.map((p) => {
      const m = actionMatcher(p);
      return m.kind === 'prefix' ? like(adminAuditLog.action, m.value) : eq(adminAuditLog.action, m.value);
    }));
    const rows = await db
      .select({
        id:           adminAuditLog.id,
        action:       adminAuditLog.action,
        createdAt:    adminAuditLog.createdAt,
        targetUserId: adminAuditLog.targetUserId,
        metadata:     adminAuditLog.metadata,
        first:        user.firstName,
        last:         user.lastName,
      })
      .from(adminAuditLog)
      .leftJoin(user, eq(user.id, adminAuditLog.actorUserId))
      .where(and(eq(adminAuditLog.targetOrgId, orgId), actionMatch))
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(limit);
    return rows.map((r) => ({
      id:           r.id,
      action:       r.action,
      createdAt:    r.createdAt,
      targetUserId: r.targetUserId,
      metadata:     r.metadata,
      actorName:    `${r.first ?? ''} ${r.last ?? ''}`.trim(),
    }));
  },
};
