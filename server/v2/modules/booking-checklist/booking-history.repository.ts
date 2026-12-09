import { desc, inArray, lte, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingHistory } from "@shared/schema";
import type { ChecklistActor, HistoryDraft, HistoryRowFact } from "./booking-checklist.types";

const KEEP_PER_BOOKING = 3;

export const bookingHistoryRepository = {
  async insertMany(orgId: string, bookingId: string, drafts: HistoryDraft[], actor: ChecklistActor): Promise<void> {
    if (drafts.length === 0) return;
    await db.insert(bookingHistory).values(
      drafts.map((d) => ({
        bookingId,
        orgId,
        kind: d.kind,
        what: d.what,
        effect: d.effect,
        actorType: actor.type,
        actorId: actor.id,
        actorName: actor.name,
      })),
    );
  },

  /** The newest three rows of each booking. */
  async findLatest(bookingIds: string[]): Promise<Map<string, HistoryRowFact[]>> {
    const out = new Map<string, HistoryRowFact[]>();
    if (bookingIds.length === 0) return out;
    // Rank inside the database so only the newest rows of each booking are read.
    const ranked = db
      .select({
        id: bookingHistory.id,
        bookingId: bookingHistory.bookingId,
        what: bookingHistory.what,
        effect: bookingHistory.effect,
        at: bookingHistory.createdAt,
        actorName: bookingHistory.actorName,
        rn: sql<number>`row_number() over (partition by ${bookingHistory.bookingId} order by ${bookingHistory.createdAt} desc, ${bookingHistory.id} desc)`.as("rn"),
      })
      .from(bookingHistory)
      .where(inArray(bookingHistory.bookingId, bookingIds))
      .as("ranked");
    const rows = await db
      .select({
        id: ranked.id,
        bookingId: ranked.bookingId,
        what: ranked.what,
        effect: ranked.effect,
        at: ranked.at,
        actorName: ranked.actorName,
      })
      .from(ranked)
      .where(lte(ranked.rn, KEEP_PER_BOOKING))
      .orderBy(desc(ranked.at), desc(ranked.id));
    for (const { bookingId, ...rest } of rows) {
      out.set(bookingId, [...(out.get(bookingId) ?? []), rest]);
    }
    return out;
  },
};
