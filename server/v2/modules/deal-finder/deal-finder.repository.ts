import { and, eq, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { COMMUNITY_POST_SOURCE_DEAL_FINDER, community_posts } from "@shared/schema";
import type { CommunityPost, InsertCommunityPost } from "@shared/schema";
import { findCommunityFeed, visibleToStaff, type CommunityFeedResult, type CommunityFeedRow } from "../community-post/community-post.repository";
import type { DealFinderFeedFilters, DealFinderPostColumns } from "./deal-finder.types";

/** A feed row: the card columns, the derived figures, who owns it and its stored status. */
export type DealFinderFeedRow = CommunityFeedRow;

/**
 * The caller's own, still-live post. A post is gone once it has a withdrawal time, even when it is hidden (a hidden post
 * the owner removed keeps status 'hidden' but has withdrawn_at set), so both are checked.
 */
function ownLive(userId: string): SQL {
  return sql`(${community_posts.created_by} = ${userId} AND ${community_posts.status} <> 'withdrawn' AND ${community_posts.withdrawn_at} IS NULL)`;
}

export const dealFinderRepository = {
  /**
   * One page of the Deal finder feed, newest first.
   * all: what staff see (active, travel date not past) OR the caller's own live posts (hidden ones included).
   * mine: the caller's own live posts, any travel date.
   */
  async findFeedPaginated(filters: DealFinderFeedFilters, userId: string): Promise<CommunityFeedResult> {
    // The same filters, facets and summary as the staff feed (one shared query); only who may see which posts differs.
    return findCommunityFeed({
      filters,
      base: (filters.owner === "mine" ? ownLive(userId) : or(visibleToStaff(), ownLive(userId))) as SQL,
    });
  },

  /** The caller's own post by id (any status except withdrawn), else null. */
  async findOwnLive(id: string, userId: string): Promise<CommunityPost | null> {
    const [row] = await db
      .select()
      .from(community_posts)
      .where(and(eq(community_posts.id, id), ownLive(userId)))
      .limit(1);
    return row ?? null;
  },

  /** Inserts a Deal finder post (source 'deal-finder', external id = its own id). */
  async insert(data: InsertCommunityPost): Promise<CommunityPost> {
    const [row] = await db.insert(community_posts).values(data).returning();
    return row;
  },

  /**
   * Edits the caller's own live post in ONE statement. The status is never touched (a hidden post stays hidden);
   * content_updated_at moves (now()) only when `contentChanged`. Null = not theirs, withdrawn or unknown.
   */
  async updateOwn(id: string, userId: string, columns: DealFinderPostColumns, contentChanged: boolean): Promise<CommunityPost | null> {
    const [row] = await db
      .update(community_posts)
      .set({
        ...columns,
        ...(contentChanged ? { content_updated_at: sql`now()` } : {}),
        updated_at: sql`now()`,
      })
      .where(and(eq(community_posts.id, id), ownLive(userId)))
      .returning();
    return row ?? null;
  },

  /**
   * The ingest withdraw (hidden stays hidden, the first withdrawal time is kept) plus an ownership guard.
   * Idempotent: a post already removed is returned as is with `changed: false` (so the caller does not log it again).
   * Null = not theirs or unknown.
   */
  async withdrawOwn(id: string, userId: string): Promise<{ post: CommunityPost; changed: boolean } | null> {
    const ownRow = and(
      eq(community_posts.id, id),
      eq(community_posts.created_by, userId),
      eq(community_posts.source, COMMUNITY_POST_SOURCE_DEAL_FINDER),
    );
    const [removed] = await db
      .update(community_posts)
      .set({
        status: sql`CASE WHEN ${community_posts.status} = 'hidden' THEN 'hidden' ELSE 'withdrawn' END`,
        withdrawn_at: sql`now()`,
        updated_at: sql`now()`,
      })
      .where(and(ownRow, sql`${community_posts.withdrawn_at} IS NULL`))
      .returning();
    if (removed) return { post: removed, changed: true };

    // Nothing was changed: either it is not theirs / unknown, or it was already removed earlier.
    const [existing] = await db.select().from(community_posts).where(ownRow).limit(1);
    return existing ? { post: existing, changed: false } : null;
  },
};
