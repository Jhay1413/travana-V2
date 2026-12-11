import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { messageQuickReplies, type MessageQuickReply } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import type { QuickReplyWrite, ReplyChannel } from "./quick-replies.types";

// Every query is scoped by org_id. A "me" reply is only ever returned to (or changed by) its owner, in the same WHERE
// clause, so another person's private reply is indistinguishable from one that does not exist.

/** The table is not in the database yet (Postgres 42P01, possibly wrapped by the driver): reads see no rows. */
function isUndefinedTable(err: unknown): boolean {
  const codeOf = (e: unknown): unknown => (typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined);
  const cause = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  return codeOf(err) === "42P01" || codeOf(cause) === "42P01";
}

async function readOr<T>(fallback: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isUndefinedTable(err)) return fallback;
    throw err;
  }
}

/** Before the table exists a write cannot be done: say so in plain words (503) instead of a raw database error. */
async function writeOrUnavailable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isUndefinedTable(err)) throw new AppError("Ready-made replies can't be saved until the latest database update has been applied.", 503);
    throw err;
  }
}

function visibleTo(orgId: string, userId: string): SQL {
  return and(
    eq(messageQuickReplies.orgId, orgId),
    or(eq(messageQuickReplies.visibility, "team"), eq(messageQuickReplies.ownerUserId, userId)),
  ) as SQL;
}

export const quickRepliesRepository = {
  /** Team replies of the agency plus the caller's own private ones, optionally only those offered on a channel. */
  listVisible(orgId: string, userId: string, channel?: ReplyChannel): Promise<MessageQuickReply[]> {
    return readOr<MessageQuickReply[]>([], () => {
      const conds: SQL[] = [visibleTo(orgId, userId)];
      if (channel) conds.push(sql`${messageQuickReplies.channels} @> ${JSON.stringify([channel])}::jsonb`);
      return db
        .select()
        .from(messageQuickReplies)
        .where(and(...conds))
        .orderBy(desc(messageQuickReplies.useCount), asc(messageQuickReplies.title), asc(messageQuickReplies.id));
    });
  },

  async findVisibleById(orgId: string, userId: string, id: string): Promise<MessageQuickReply | null> {
    return readOr<MessageQuickReply | null>(null, async () => {
      const [row] = await db
        .select()
        .from(messageQuickReplies)
        .where(and(eq(messageQuickReplies.id, id), visibleTo(orgId, userId)))
        .limit(1);
      return row ?? null;
    });
  },

  insert(orgId: string, userId: string, data: QuickReplyWrite): Promise<MessageQuickReply> {
    return writeOrUnavailable(async () => {
      const [row] = await db
        .insert(messageQuickReplies)
        .values({
          orgId,
          title: data.title,
          body: data.body,
          channels: data.channels,
          visibility: data.visibility,
          ownerUserId: data.ownerUserId,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();
      return row;
    });
  },

  update(orgId: string, userId: string, id: string, data: QuickReplyWrite): Promise<MessageQuickReply | null> {
    return writeOrUnavailable(async () => {
      const [row] = await db
        .update(messageQuickReplies)
        .set({
          title: data.title,
          body: data.body,
          channels: data.channels,
          visibility: data.visibility,
          ownerUserId: data.ownerUserId,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(and(eq(messageQuickReplies.id, id), visibleTo(orgId, userId)))
        .returning();
      return row ?? null;
    });
  },

  delete(orgId: string, userId: string, id: string): Promise<boolean> {
    return writeOrUnavailable(async () => {
      const rows = await db
        .delete(messageQuickReplies)
        .where(and(eq(messageQuickReplies.id, id), visibleTo(orgId, userId)))
        .returning({ id: messageQuickReplies.id });
      return rows.length > 0;
    });
  },

  /** Atomic +1, so two agents inserting the same reply never lose a count. */
  async incrementUse(orgId: string, id: string): Promise<void> {
    await db
      .update(messageQuickReplies)
      .set({ useCount: sql`${messageQuickReplies.useCount} + 1`, lastUsedAt: new Date() })
      .where(and(eq(messageQuickReplies.id, id), eq(messageQuickReplies.orgId, orgId)));
  },
};
