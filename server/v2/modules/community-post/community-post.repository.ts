import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts, travel_deal, user } from "@shared/schema";
import type { CommunityPost, CommunityPostStatus } from "@shared/schema";
import type { ScopeOrTrusted } from "../../utils/scope-conditions";
import { communityCopyExistsSql, communityCopyIdSql, communityCopyQuoteIdSql, liveCopyCond } from "../social-post/social-post.repository";
import type {
  CommunityPostAdminFilters,
  CommunityPostAdminRow,
  CommunityPostListFilters,
  CommunityPostRow,
} from "./community-post.types";

/** The London calendar day of an instant (SQL), e.g. 23:30 UTC in June is already tomorrow in London. `now` defaults to now(). */
export function londonDateAt(now: SQL = sql`now()`): SQL {
  return sql`((${now}) AT TIME ZONE 'Europe/London')::date`;
}

/** Staff see a post while it is active and its travel date (London calendar day) has not passed. No date = always. */
export function visibleToStaff(): SQL {
  return sql`(${community_posts.status} = 'active' AND (${community_posts.travel_date} IS NULL OR ${community_posts.travel_date} >= ${londonDateAt()}))`;
}

export function likePattern(term: string): string {
  return `%${term.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function searchCond(term: string): SQL {
  const p = likePattern(term);
  return sql`(LOWER(${community_posts.title}) LIKE ${p} OR LOWER(COALESCE(${community_posts.subtitle}, '')) LIKE ${p} OR LOWER(COALESCE(${community_posts.destination}, '')) LIKE ${p} OR LOWER(COALESCE(${community_posts.country}, '')) LIKE ${p} OR LOWER(COALESCE(${community_posts.hotel_name}, '')) LIKE ${p})`;
}

/** The columns every community card has (no per-caller data). */
export const cardColumns = {
  id: community_posts.id,
  title: community_posts.title,
  subtitle: community_posts.subtitle,
  destination: community_posts.destination,
  country: community_posts.country,
  hotel_name: community_posts.hotel_name,
  tour_operator: community_posts.tour_operator,
  departure_airport: community_posts.departure_airport,
  board_basis: community_posts.board_basis,
  nights: community_posts.nights,
  travel_date: community_posts.travel_date,
  price: community_posts.price,
  price_basis: community_posts.price_basis,
  currency: community_posts.currency,
  deal_url: community_posts.deal_url,
  images: community_posts.images,
  created_at: community_posts.created_at,
};

/** Card columns plus the caller's own shop copy (resolved in their shop slot only; never another shop's or agency's). */
function staffColumns(scope: ScopeOrTrusted) {
  return {
    ...cardColumns,
    added_post_id: communityCopyIdSql(community_posts.id, scope),
    added_quote_id: communityCopyQuoteIdSql(community_posts.id, scope),
  };
}

export const communityPostRepository = {
  /** One page of the staff feed (active, not past), newest first, with the caller's own shop copy resolved. */
  async findVisiblePaginated(filters: CommunityPostListFilters, scope: ScopeOrTrusted): Promise<{ rows: CommunityPostRow[]; total: number }> {
    const where = and(
      visibleToStaff(),
      filters.search ? searchCond(filters.search) : undefined,
      filters.destination ? sql`LOWER(COALESCE(${community_posts.destination}, '')) LIKE ${likePattern(filters.destination)}` : undefined,
      filters.added === "added" ? communityCopyExistsSql(community_posts.id, scope) : undefined,
      filters.added === "not_added" ? sql`NOT ${communityCopyExistsSql(community_posts.id, scope)}` : undefined,
    );
    const [rows, [count]] = await Promise.all([
      db
        .select(staffColumns(scope))
        .from(community_posts)
        .where(where)
        .orderBy(desc(community_posts.created_at), desc(community_posts.id))
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize),
      db.select({ total: sql<number>`count(*)::int` }).from(community_posts).where(where),
    ]);
    return { rows, total: Number(count?.total ?? 0) };
  },

  /** One visible post as a staff row (with the caller's own shop copy id), else null. */
  async findVisibleRowById(id: string, scope: ScopeOrTrusted): Promise<CommunityPostRow | null> {
    const [row] = await db
      .select(staffColumns(scope))
      .from(community_posts)
      .where(and(eq(community_posts.id, id), visibleToStaff()))
      .limit(1);
    return row ?? null;
  },

  /** The full row when staff may still use it (active, travel date not past), else null. */
  async findVisibleById(id: string): Promise<CommunityPost | null> {
    const [row] = await db
      .select()
      .from(community_posts)
      .where(and(eq(community_posts.id, id), visibleToStaff()))
      .limit(1);
    return row ?? null;
  },

  async findById(id: string): Promise<CommunityPost | null> {
    const [row] = await db.select().from(community_posts).where(eq(community_posts.id, id)).limit(1);
    return row ?? null;
  },

  /** Super Admin list: every status, newest first. Carries no per-caller copy id (no agency's copy is exposed). */
  async findAllPaginated(filters: CommunityPostAdminFilters): Promise<{ rows: CommunityPostAdminRow[]; total: number }> {
    const where = and(
      filters.status ? eq(community_posts.status, filters.status) : undefined,
      filters.search ? searchCond(filters.search) : undefined,
    );
    const [rows, [count]] = await Promise.all([
      db
        .select({
          ...cardColumns,
          external_id: community_posts.external_id,
          source: community_posts.source,
          status: community_posts.status,
          content_updated_at: community_posts.content_updated_at,
          updated_at: community_posts.updated_at,
          creator_name: sql<string | null>`(SELECT ${user.name} FROM ${user} WHERE ${user.id} = ${community_posts.created_by})`,
          // Copies whose quote was deleted no longer count.
          added_count: sql<number>`(SELECT count(*)::int FROM ${travel_deal} WHERE ${and(eq(travel_deal.community_post_id, community_posts.id), liveCopyCond())})`,
        })
        .from(community_posts)
        .where(where)
        .orderBy(desc(community_posts.created_at), desc(community_posts.id))
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize),
      db.select({ total: sql<number>`count(*)::int` }).from(community_posts).where(where),
    ]);
    return { rows, total: Number(count?.total ?? 0) };
  },

  /**
   * Hide or unhide in one conditional statement; a withdrawn post is never touched (its source owns it).
   * Null = no row changed (unknown id or withdrawn): the caller tells the two apart.
   */
  async updateStatus(id: string, status: Exclude<CommunityPostStatus, "withdrawn">): Promise<CommunityPost | null> {
    const [row] = await db
      .update(community_posts)
      .set({ status, updated_at: new Date() })
      .where(
        and(
          eq(community_posts.id, id),
          sql`${community_posts.status} <> 'withdrawn'`,
          // A post with a withdrawal time (removed by its owner or its source while hidden) is never shown again.
          status === "active" ? sql`${community_posts.withdrawn_at} IS NULL` : undefined,
        ),
      )
      .returning();
    return row ?? null;
  },
};
