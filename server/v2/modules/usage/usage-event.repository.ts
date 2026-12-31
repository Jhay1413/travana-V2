import { db } from "../../config/database";
import { usageEvent, user, type InsertUsageEvent, type UsageEvent } from "@shared/schema";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { UsageMetric } from "@shared/usage/usage.contract";
import type { UsageAgentTotal, UsageDayTotal, UsageMonthTotal, UsageTypeTotal } from "./usage.types";

/** `from` inclusive, `to` exclusive. */
export interface UsageRange {
  from: Date;
  to: Date;
}

// Day and month buckets are London calendar ones (occurred_at is timestamptz).
const londonDay = sql<string>`to_char(${usageEvent.occurredAt} AT TIME ZONE 'Europe/London', 'YYYY-MM-DD')`;
const londonMonth = sql<string>`to_char(${usageEvent.occurredAt} AT TIME ZONE 'Europe/London', 'YYYY-MM')`;
const total = sql<number>`sum(${usageEvent.count})::int`;

const inRange = (orgId: string, range: UsageRange) =>
  and(eq(usageEvent.orgId, orgId), gte(usageEvent.occurredAt, range.from), lt(usageEvent.occurredAt, range.to));

export const usageEventRepository = {
  /** Null when the row's (org, metric, dedupe key) was already counted. Rows without a key always insert. */
  async insert(values: InsertUsageEvent): Promise<UsageEvent | null> {
    const [row] = await db
      .insert(usageEvent)
      .values(values)
      .onConflictDoNothing({ target: [usageEvent.orgId, usageEvent.metric, usageEvent.dedupeKey] })
      .returning();
    return row ?? null;
  },

  /** Returns how many rows were removed. Without an org nothing is touched. */
  async deleteByDedupeKeys(orgId: string, metric: UsageMetric, keys: string[]): Promise<number> {
    if (!orgId || keys.length === 0) return 0;
    const rows = await db
      .delete(usageEvent)
      .where(and(eq(usageEvent.orgId, orgId), eq(usageEvent.metric, metric), inArray(usageEvent.dedupeKey, keys)))
      .returning({ id: usageEvent.id });
    return rows.length;
  },

  /** When the org's first usage was recorded, or null when nothing has been. */
  async firstEventAt(orgId: string): Promise<Date | null> {
    if (!orgId) return null;
    const [row] = await db
      .select({ occurredAt: usageEvent.occurredAt })
      .from(usageEvent)
      .where(eq(usageEvent.orgId, orgId))
      .orderBy(usageEvent.occurredAt)
      .limit(1);
    return row?.occurredAt ?? null;
  },

  /** When any agency's first usage was recorded (the go-live moment), or null when nothing has been. */
  async earliestEventAt(): Promise<Date | null> {
    const [row] = await db.select({ occurredAt: usageEvent.occurredAt }).from(usageEvent).orderBy(usageEvent.occurredAt).limit(1);
    return row?.occurredAt ?? null;
  },

  /** Every org with usage in the range. Only for the alert job, which covers all agencies. */
  async listOrgIds(range: UsageRange): Promise<string[]> {
    const rows = await db
      .selectDistinct({ orgId: usageEvent.orgId })
      .from(usageEvent)
      .where(and(gte(usageEvent.occurredAt, range.from), lt(usageEvent.occurredAt, range.to)));
    return rows.map((r) => r.orgId);
  },

  async monthlyTotals(orgId: string, range: UsageRange): Promise<UsageMonthTotal[]> {
    if (!orgId) return [];
    const rows = await db
      .select({ month: londonMonth, metric: usageEvent.metric, count: total })
      .from(usageEvent)
      .where(inRange(orgId, range))
      .groupBy(londonMonth, usageEvent.metric);
    return rows as UsageMonthTotal[];
  },

  async dailyTotals(orgId: string, range: UsageRange): Promise<UsageDayTotal[]> {
    if (!orgId) return [];
    const rows = await db
      .select({ date: londonDay, metric: usageEvent.metric, count: total })
      .from(usageEvent)
      .where(inRange(orgId, range))
      .groupBy(londonDay, usageEvent.metric);
    return rows as UsageDayTotal[];
  },

  async typeTotals(orgId: string, range: UsageRange): Promise<UsageTypeTotal[]> {
    if (!orgId) return [];
    const rows = await db
      .select({ metric: usageEvent.metric, type: usageEvent.type, count: total })
      .from(usageEvent)
      .where(inRange(orgId, range))
      .groupBy(usageEvent.metric, usageEvent.type);
    return rows as UsageTypeTotal[];
  },

  async agentTotals(orgId: string, range: UsageRange): Promise<UsageAgentTotal[]> {
    if (!orgId) return [];
    const rows = await db
      .select({ metric: usageEvent.metric, userId: usageEvent.userId, userName: user.name, source: usageEvent.source, count: total })
      .from(usageEvent)
      .leftJoin(user, eq(user.id, usageEvent.userId))
      .where(inRange(orgId, range))
      .groupBy(usageEvent.metric, usageEvent.userId, user.name, usageEvent.source);
    return rows as UsageAgentTotal[];
  },
};
