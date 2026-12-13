import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { channelEvents, customerMessageLog, user as userTable, type InsertChannelEvent } from "@shared/schema";
import { isUndefinedTableError } from "../../utils/pg-errors";
import { FAILED_SKIP_REASONS } from "./channels-activity.reasons";
import type { AutoLogGroup, ChannelEventWithActor } from "./channels-activity.types";

// Repository: the Integrations page's local data. channel_events (who reconnected / disconnected a channel) and
// customer_message_log read-only (the automatic messages). Every query is scoped by org_id.

/**
 * Automatic means "not pressed by a person": a staff send (trigger_source staff, staff.quote-link ...) is left out.
 * Same table the Messages page counts from.
 */
const NOT_STAFF = sql`(${customerMessageLog.triggerSource} is null or ${customerMessageLog.triggerSource} not like 'staff%')`;

async function readEvents(orgId: string, limit: number): Promise<ChannelEventWithActor[]> {
  const rows = await db
    .select({
      id: channelEvents.id,
      channelType: channelEvents.channelType,
      channelId: channelEvents.channelId,
      channelName: channelEvents.channelName,
      event: channelEvents.event,
      actorName: userTable.name,
      createdAt: channelEvents.createdAt,
    })
    .from(channelEvents)
    .leftJoin(userTable, eq(userTable.id, channelEvents.actorId))
    .where(eq(channelEvents.orgId, orgId))
    .orderBy(desc(channelEvents.createdAt), desc(channelEvents.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, event: r.event === "disconnected" ? "disconnected" : "reconnect_started" }));
}

export const channelsActivityRepository = {
  async insertEvent(row: InsertChannelEvent): Promise<void> {
    await db.insert(channelEvents).values(row);
  },

  /**
   * Newest first, with the display name of whoever pressed it (null when the person was deleted). Empty while the
   * channel_events table is not in the database yet, so the page still shows its other events before the update is run.
   */
  async listEvents(orgId: string, limit: number): Promise<ChannelEventWithActor[]> {
    try {
      return await readEvents(orgId, limit);
    } catch (err) {
      if (isUndefinedTableError(err)) return [];
      throw err;
    }
  },

  /**
   * Sent and not-sent automatic messages since `since`, one row per London day + purpose + channel + status, with the
   * count and the latest time in the group. Pending rows (still being sent), intentional skips and 'unknown' channel rows are ignored. Newest group first.
   */
  async autoGroups(orgId: string, since: Date, limit: number): Promise<AutoLogGroup[]> {
    const day = sql<string>`to_char(${customerMessageLog.createdAt} at time zone 'Europe/London', 'YYYY-MM-DD')`;
    const rows = await db
      .select({
        day,
        purpose: customerMessageLog.purpose,
        channel: customerMessageLog.channel,
        status: customerMessageLog.status,
        n: sql<number>`count(*)::int`,
        latest: sql<Date>`max(${customerMessageLog.createdAt})`,
      })
      .from(customerMessageLog)
      .where(
        and(
          eq(customerMessageLog.orgId, orgId),
          gte(customerMessageLog.createdAt, since),
          sql`${customerMessageLog.channel} <> 'unknown'`,
          // Sent, or skipped for a genuine failure; an intentional skip (quiet hours, opted out ...) is not activity.
          or(
            eq(customerMessageLog.status, "sent"),
            and(eq(customerMessageLog.status, "skipped"), inArray(customerMessageLog.reason, [...FAILED_SKIP_REASONS])),
          ),
          NOT_STAFF,
        ),
      )
      .groupBy(day, customerMessageLog.purpose, customerMessageLog.channel, customerMessageLog.status)
      .orderBy(desc(sql`max(${customerMessageLog.createdAt})`))
      .limit(limit);
    return rows.map((r) => ({
      day: r.day,
      purpose: r.purpose,
      channel: r.channel,
      status: r.status === "sent" ? "sent" : "skipped",
      count: Number(r.n),
      latest: new Date(r.latest),
    }));
  },

  /** Automatic messages with status sent since `since` for this agency. */
  async countAutoSent(orgId: string, since: Date): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(customerMessageLog)
      .where(and(eq(customerMessageLog.orgId, orgId), eq(customerMessageLog.status, "sent"), gte(customerMessageLog.createdAt, since), NOT_STAFF));
    return Number(row?.n ?? 0);
  },
};
