import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts, travel_deal, user } from "@shared/schema";
import type { CommunityPost, CommunityPostStatus } from "@shared/schema";
import { COMMUNITY_REGION_KEYS, COMMUNITY_REGION_LABELS } from "@shared/community/community-region";
import { COMMUNITY_PRICE_BUCKETS, COMMUNITY_WHO_FOR, type CommunityPriceKey } from "@shared/community/community-feed.contract";
import type { ScopeOrTrusted } from "../../utils/scope-conditions";
import { createGate } from "../../utils/concurrency-gate";
import { communityCopyExistsSql, communityCopyIdSql, communityCopyQuoteIdSql, liveCopyCond } from "../social-post/social-post.repository";
import {
  cardColumns,
  derivedColumns,
  derivedColumnsAt,
  destinationKeyExpr,
  feedConds,
  fromExpr,
  likePattern,
  londonDateAt,
  posterNameExpr,
  pricePerPersonExpr,
  priceBucketCond,
  receivedDayExpr,
  regionExpr,
  searchCond,
  todayAt,
  visibleToStaff,
  whenCond,
  type FeedDimension,
} from "./community-post.sql";
import type {
  CommunityFacets,
  CommunityFacetValue,
  CommunityFeedFilters,
  CommunityPostAdminFilters,
  CommunityPostAdminRow,
  CommunityPostCardRow,
  CommunityPostDerivedRow,
  CommunityPostListFilters,
  CommunityPostRow,
  CommunitySummary,
} from "./community-post.types";

// The pure SQL fragments live in community-post.sql.ts; these names stay importable from here.
export { cardColumns, likePattern, londonDateAt, searchCond, visibleToStaff };

/** One feed row as the shared feed query returns it: card columns, derived figures, owner and status, and the caller's own copy. */
export interface CommunityFeedRow extends CommunityPostCardRow, CommunityPostDerivedRow {
  created_by: string | null;
  status: CommunityPostStatus;
  added_post_id: string | null;
  added_quote_id: string | null;
}

export interface CommunityFeedRequest {
  filters: CommunityFeedFilters;
  /** Who may see which posts at all (staff: active and not past; Deal finder: also their own). Also bounds the summary. */
  base: SQL;
  /** Extra conditions applied to the rows AND every facet (e.g. the staff "added" filter). */
  extra?: SQL[];
  /** The caller's own shop copy of each post (staff only). */
  addedPostId?: SQL<string | null>;
  addedQuoteId?: SQL<string | null>;
  /** A fixed clock (tests pin a Monday or a clock-change day); the database's now() when absent. */
  now?: Date;
}

export interface CommunityFeedResult {
  rows: CommunityFeedRow[];
  total: number;
  /** Computed on page 1 only; null for page > 1 (the client keeps the ones from page 1). */
  facets: CommunityFacets | null;
  summary: CommunitySummary | null;
}

const NO_COPY = sql<string | null>`NULL`;
/** Facet lists are bounded: nobody scrolls past this many destinations. */
const FACET_VALUE_LIMIT = 200;
/** The most feed queries one request runs on the pool at once. */
export const FEED_CONCURRENCY = 3;

const sortFacet = (a: CommunityFacetValue, b: CommunityFacetValue) => b.count - a.count || a.value.localeCompare(b.value);

/** Values the caller filtered on stay listed (count 0) even when nothing matches them, so they can be unticked. */
function withSelected(values: CommunityFacetValue[], selected: readonly string[], caseInsensitive = false): CommunityFacetValue[] {
  const key = (v: string) => (caseInsensitive ? v.trim().toLowerCase() : v);
  const known = new Set(values.map((v) => key(v.value)));
  const missing = selected.filter((s) => !known.has(key(s))).map((value) => ({ value, count: 0 }));
  return [...values, ...missing].sort(sortFacet);
}

/**
 * ONE query shape for the staff feed and the Deal finder feed. The rows and the facets read the same filtered source:
 * every facet is a single grouped aggregate over "everything except its own dimension" (never one query per option), and
 * nothing is looked up per row (the poster's name is a join, the figures are SQL expressions).
 */
export async function findCommunityFeed(req: CommunityFeedRequest): Promise<CommunityFeedResult> {
  const { filters, now } = req;
  const extra = req.extra ?? [];
  const conds = (skip?: FeedDimension) => [...extra, ...feedConds(filters, skip, now)];
  const source = (skip?: FeedDimension, more?: SQL) => and(req.base, ...conds(skip), more);
  /** A FILTER (WHERE ...) clause over the given conditions (true when there are none). */
  const matching = (...parts: (SQL | undefined)[]) => and(...parts) ?? sql`true`;
  // At most FEED_CONCURRENCY queries on the pool at once (one request must not take ten connections).
  const gate = createGate(FEED_CONCURRENCY);

  const rowsQuery = () =>
    db
      .select({
        ...cardColumns,
        ...derivedColumnsAt(now),
        poster_name: posterNameExpr,
        created_by: community_posts.created_by,
        status: community_posts.status,
        added_post_id: req.addedPostId ?? NO_COPY,
        added_quote_id: req.addedQuoteId ?? NO_COPY,
      })
      .from(community_posts)
      .leftJoin(user, eq(community_posts.created_by, user.id))
      .where(source())
      .orderBy(...orderFor(filters.sort))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize);

  // Page 2 and later: the rows and the filtered total only. Facets and the summary are page 1's job (null here).
  if (filters.page > 1) {
    const [rows, [totalRow]] = await Promise.all([
      gate(rowsQuery),
      gate(() => db.select({ total: sql<number>`count(*)::int` }).from(community_posts).leftJoin(user, eq(community_posts.created_by, user.id)).where(source())),
    ]);
    return { rows, total: Number(totalRow?.total ?? 0), facets: null, summary: null };
  }

  const groupFacet = async (value: SQL<string | null>, skip: FeedDimension, notBlank: SQL): Promise<CommunityFacetValue[]> => {
    const rows = await db
      .select({ value, n: sql<number>`count(*)::int` })
      .from(community_posts)
      .leftJoin(user, eq(community_posts.created_by, user.id))
      .where(source(skip, notBlank))
      .groupBy(value)
      .orderBy(sql`count(*) DESC`, asc(sql`1`))
      .limit(FACET_VALUE_LIMIT);
    return rows.flatMap((r) => (r.value === null ? [] : [{ value: r.value, count: Number(r.n) }]));
  };

  // ONE aggregate over the visible feed gives the filtered total, the tab counts, the price buckets and the summary: each figure is
  // a FILTER (WHERE ...) over its own condition set (every filter except its own dimension), so nothing is scanned twice.
  const aggregate = () =>
    db
      .select({
        total: sql<number>`(count(*) FILTER (WHERE ${matching(...conds())}))::int`,
        today: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("when"), whenCond("today", now))}))::int`,
        yesterday: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("when"), whenCond("yesterday", now))}))::int`,
        week: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("when"), whenCond("week", now))}))::int`,
        all: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("when"))}))::int`,
        u300: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("price"), priceBucketCond("u300"))}))::int`,
        p300: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("price"), priceBucketCond("300"))}))::int`,
        p600: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("price"), priceBucketCond("600"))}))::int`,
        p1000: sql<number>`(count(*) FILTER (WHERE ${matching(...conds("price"), priceBucketCond("1000"))}))::int`,
        summaryAll: sql<number>`count(*)::int`,
        summaryNew: sql<number>`(count(*) FILTER (WHERE ${receivedDayExpr} = ${todayAt(now)}))::int`,
      })
      .from(community_posts)
      .leftJoin(user, eq(community_posts.created_by, user.id))
      .where(req.base);

  const [rows, [agg], regionRows, dests, board, who, from] = await Promise.all([
    gate(rowsQuery),
    gate(aggregate),
    gate(() =>
      db
        .select({ value: regionExpr, n: sql<number>`count(*)::int` })
        .from(community_posts)
        .leftJoin(user, eq(community_posts.created_by, user.id))
        .where(source("regions"))
        .groupBy(regionExpr),
    ),
    // Destinations group case-insensitively (spaces trimmed), showing one representative spelling.
    gate(async () => {
      const grouped = await db
        .select({ value: sql<string>`min(trim(${community_posts.destination}))`, n: sql<number>`count(*)::int` })
        .from(community_posts)
        .leftJoin(user, eq(community_posts.created_by, user.id))
        .where(source("dests", sql`${destinationKeyExpr} <> ''`))
        .groupBy(destinationKeyExpr)
        .orderBy(sql`count(*) DESC`, asc(sql`1`))
        .limit(FACET_VALUE_LIMIT);
      return grouped.map((r) => ({ value: r.value, count: Number(r.n) }));
    }),
    gate(() => groupFacet(sql<string | null>`${community_posts.board_basis}`, "board", sql`trim(COALESCE(${community_posts.board_basis}, '')) <> ''`)),
    gate(() => groupFacet(sql<string | null>`${community_posts.who_for}`, "who", sql`${community_posts.who_for} IS NOT NULL`)),
    gate(() => groupFacet(fromExpr, "from", sql`true`)),
  ]);

  const regionCounts = new Map(regionRows.map((r) => [r.value, Number(r.n)]));
  const regions = COMMUNITY_REGION_KEYS.map((key) => ({ key: key as string, label: COMMUNITY_REGION_LABELS[key], count: regionCounts.get(key) ?? 0 }));
  const other = regionCounts.get("other") ?? 0;
  // A selected "other" stays listed (count 0) so it can be unticked.
  if (other > 0 || filters.regions.includes("other")) regions.push({ key: "other", label: COMMUNITY_REGION_LABELS.other, count: other });

  const priceCounts: Record<CommunityPriceKey, number> = { u300: agg.u300, "300": agg.p300, "600": agg.p600, "1000": agg.p1000 };
  const whoCounts = new Map(who.map((w) => [w.value, w.count]));
  const facets: CommunityFacets = {
    when: { today: Number(agg.today), yesterday: Number(agg.yesterday), week: Number(agg.week), all: Number(agg.all) },
    regions,
    dests: withSelected(dests, filters.dests, true),
    price: COMMUNITY_PRICE_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: Number(priceCounts[b.key]) })),
    board: withSelected(board, filters.board),
    // The four audiences always show (zero counts included), in the design's order.
    who: COMMUNITY_WHO_FOR.map((value) => ({ value, count: whoCounts.get(value) ?? 0 })),
    from: withSelected(from, filters.from),
  };

  return { rows, total: Number(agg.total), facets, summary: { all: Number(agg.summaryAll), newToday: Number(agg.summaryNew) } };
}

function orderFor(sort: CommunityFeedFilters["sort"]): SQL[] {
  const newest = [sql`${community_posts.created_at} DESC`, sql`${community_posts.id} DESC`];
  if (sort === "price") return [sql`${pricePerPersonExpr} ASC NULLS LAST`, ...newest];
  if (sort === "soon") return [sql`${community_posts.travel_date} ASC NULLS LAST`, ...newest];
  return newest;
}

export const communityPostRepository = {
  /**
   * The staff feed: active posts whose travel date has not passed, filtered, sorted and paged, with facet counts and the summary,
   * and the caller's own shop copy of each post resolved (never another shop's or agency's).
   */
  async findVisiblePaginated(filters: CommunityPostListFilters, scope: ScopeOrTrusted): Promise<CommunityFeedResult> {
    return findCommunityFeed({
      filters,
      base: visibleToStaff(),
      extra: [
        ...(filters.added === "added" ? [communityCopyExistsSql(community_posts.id, scope)] : []),
        ...(filters.added === "not_added" ? [sql`NOT ${communityCopyExistsSql(community_posts.id, scope)}`] : []),
      ],
      addedPostId: communityCopyIdSql(community_posts.id, scope),
      addedQuoteId: communityCopyQuoteIdSql(community_posts.id, scope),
    });
  },

  /** One visible post as a staff row (with the caller's own shop copy id), else null. */
  async findVisibleRowById(id: string, scope: ScopeOrTrusted): Promise<CommunityPostRow | null> {
    const [row] = await db
      .select({
        ...cardColumns,
        ...derivedColumns,
        poster_name: posterNameExpr,
        added_post_id: communityCopyIdSql(community_posts.id, scope),
        added_quote_id: communityCopyQuoteIdSql(community_posts.id, scope),
      })
      .from(community_posts)
      .leftJoin(user, eq(community_posts.created_by, user.id))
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
    const creatorName = sql<string | null>`(SELECT ${user.name} FROM ${user} WHERE ${user.id} = ${community_posts.created_by})`;
    const [rows, [count]] = await Promise.all([
      db
        .select({
          ...cardColumns,
          ...derivedColumns,
          poster_name: creatorName,
          external_id: community_posts.external_id,
          source: community_posts.source,
          status: community_posts.status,
          content_updated_at: community_posts.content_updated_at,
          updated_at: community_posts.updated_at,
          creator_name: creatorName,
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
