import { and, eq, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts } from "@shared/schema";
import type { CommunityPost, InsertCommunityPost } from "@shared/schema";
import type { CommunityPostWrite } from "./community-post-ingest.types";

export const communityPostIngestRepository = {
  async findBySourceExternalId(source: string, externalId: string): Promise<CommunityPost | null> {
    const [row] = await db
      .select()
      .from(community_posts)
      .where(and(eq(community_posts.source, source), eq(community_posts.external_id, externalId)))
      .limit(1);
    return row ?? null;
  },

  /** Throws a unique violation when (source, externalId) already exists (a concurrent first delivery). */
  async insert(data: InsertCommunityPost): Promise<CommunityPost> {
    const [row] = await db.insert(community_posts).values(data).returning();
    return row;
  },

  /**
   * Applies one delivery to an existing post in ONE statement, so two deliveries cannot both pass a stale check:
   * - the row is only touched when the delivery is not older than what is stored (source_updated_at) and not older than
   *   the withdrawal (withdrawn_at); no row touched = ignored (returns null);
   * - a withdrawn post comes back to active, an admin's "hidden" is never changed (decided in SQL);
   * - source_updated_at keeps its old value when the delivery has none;
   * - content_updated_at moves (now()) only when `contentChanged`.
   */
  async applyDelivery(
    id: string,
    columns: Omit<CommunityPostWrite, "source_updated_at">,
    options: { incomingSourceUpdatedAt: Date | null; contentChanged: boolean },
  ): Promise<CommunityPost | null> {
    const incoming = options.incomingSourceUpdatedAt;
    const guards: SQL[] = [eq(community_posts.id, id)];
    if (incoming) {
      guards.push(or(isNull(community_posts.source_updated_at), lte(community_posts.source_updated_at, incoming)) as SQL);
      guards.push(or(isNull(community_posts.withdrawn_at), lt(community_posts.withdrawn_at, incoming)) as SQL);
    }
    const [row] = await db
      .update(community_posts)
      .set({
        ...columns,
        source_updated_at: incoming ?? sql`${community_posts.source_updated_at}`,
        status: sql`CASE WHEN ${community_posts.status} = 'withdrawn' THEN 'active' ELSE ${community_posts.status} END`,
        withdrawn_at: null,
        ...(options.contentChanged ? { content_updated_at: sql`now()` } : {}),
        updated_at: sql`now()`,
      })
      .where(and(...guards))
      .returning();
    return row ?? null;
  },

  /**
   * Marks the post withdrawn and records when (kept from the first withdrawal). A post an admin hid stays hidden.
   * Returns the row, or null when unknown.
   */
  async withdraw(source: string, externalId: string): Promise<CommunityPost | null> {
    const [row] = await db
      .update(community_posts)
      .set({
        status: sql`CASE WHEN ${community_posts.status} = 'hidden' THEN 'hidden' ELSE 'withdrawn' END`,
        withdrawn_at: sql`COALESCE(${community_posts.withdrawn_at}, now())`,
        updated_at: sql`now()`,
      })
      .where(and(eq(community_posts.source, source), eq(community_posts.external_id, externalId)))
      .returning();
    return row ?? null;
  },
};
