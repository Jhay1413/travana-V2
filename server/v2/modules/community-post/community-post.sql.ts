import { sql, type SQL } from "drizzle-orm";
import { community_posts, user } from "@shared/schema";
import { COMMUNITY_NO_FLIGHTS, COMMUNITY_PRICE_BUCKETS, type CommunityPriceKey } from "@shared/community/community-feed.contract";
import type { CommunityFeedFilters } from "./community-post.types";

// Pure SQL fragments of the Community posts feed (no database access): shared by the staff feed and the Deal finder feed.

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
  region: community_posts.region,
  hook: community_posts.hook,
  caption: community_posts.caption,
  who_for: community_posts.who_for,
};

/** The stored tile (NOT NULL, default 'other'), so the (status, region) index can serve the filter. */
export const regionExpr = sql<string>`${community_posts.region}`;

/** The clock of a feed query: a fixed instant (tests pin a Monday or a clock-change day), else the database's now(). */
export function clockSql(now?: Date): SQL {
  return now ? sql`${now.toISOString()}::timestamptz` : sql`now()`;
}

/** The destination as the facet groups it: case-insensitively, ignoring surrounding spaces. */
export const destinationKeyExpr = sql<string>`LOWER(trim(COALESCE(${community_posts.destination}, '')))`;

/** Price per person: the price for "pp" (or no basis), half of it (2 adults) for "total". Null with no price. */
export const pricePerPersonExpr = sql<string | null>`(CASE WHEN ${community_posts.price} IS NULL THEN NULL WHEN ${community_posts.price_basis} = 'total' THEN round(${community_posts.price} / 2, 2) ELSE ${community_posts.price} END)`;

/** "Flying from": the departure airport, or "No flights" when there is none. */
export const fromExpr = sql<string>`COALESCE(NULLIF(trim(${community_posts.departure_airport}), ''), ${sql.raw(`'${COMMUNITY_NO_FLIGHTS}'`)})`;

/** The London calendar day the post was received. */
export const receivedDayExpr = sql`((${community_posts.created_at} AT TIME ZONE 'Europe/London')::date)`;

/** The London calendar day "today" is (on the given clock). */
export function todayAt(now?: Date): SQL {
  return londonDateAt(clockSql(now));
}

/** Per-row figures derived by the database (price per person, received today). */
export function derivedColumnsAt(now?: Date) {
  return {
    price_per_person: sql<string | null>`${pricePerPersonExpr}::text`,
    is_new: sql<boolean>`(${receivedDayExpr} = ${todayAt(now)})`,
  };
}
export const derivedColumns = derivedColumnsAt();

/** The Deal finder's name. */
export const posterNameExpr = sql<string | null>`${user.name}`;

export type FeedDimension = "when" | "regions" | "dests" | "price" | "board" | "who" | "from";

const inList = (expr: SQL, values: readonly string[]): SQL => sql`${expr} IN (${sql.join(values.map((v) => sql`${v}`), sql`, `)})`;

/** The "received" window of a tab (Europe/London). "all" has no condition; "week" is since Monday. */
export function whenCond(when: CommunityFeedFilters["when"], now?: Date): SQL | undefined {
  const today = todayAt(now);
  switch (when) {
    case "today":
      return sql`${receivedDayExpr} = ${today}`;
    case "yesterday":
      return sql`${receivedDayExpr} = ${today} - 1`;
    case "week":
      return sql`${receivedDayExpr} >= date_trunc('week', ${today}::timestamp)::date`;
    default:
      return undefined;
  }
}

/** The price-per-person bucket as a condition ([from, to) in pounds). */
export function priceBucketCond(key: CommunityPriceKey): SQL {
  const bucket = COMMUNITY_PRICE_BUCKETS.find((b) => b.key === key);
  if (!bucket) return sql`false`;
  const lower = bucket.from === null ? undefined : sql`${pricePerPersonExpr} >= ${bucket.from}`;
  const upper = bucket.to === null ? undefined : sql`${pricePerPersonExpr} < ${bucket.to}`;
  return sql`(${pricePerPersonExpr} IS NOT NULL${lower ? sql` AND ${lower}` : sql``}${upper ? sql` AND ${upper}` : sql``})`;
}

/** Free-text search over the card's words and the poster's name (the query joins "user" on created_by). */
export function feedSearchCond(term: string): SQL {
  const p = likePattern(term);
  return sql`LOWER(concat_ws(' ', ${community_posts.title}, ${community_posts.subtitle}, ${community_posts.destination}, ${community_posts.country}, ${community_posts.hotel_name}, ${community_posts.caption}, ${community_posts.hook}, ${user.name})) LIKE ${p}`;
}

/** The condition of ONE filter dimension, or undefined when that filter is not active. */
export function dimensionCond(filters: CommunityFeedFilters, dim: FeedDimension, now?: Date): SQL | undefined {
  switch (dim) {
    case "when":
      return whenCond(filters.when, now);
    case "regions":
      return filters.regions.length ? inList(regionExpr, filters.regions) : undefined;
    case "dests":
      return filters.dests.length ? inList(destinationKeyExpr, filters.dests.map((d) => d.trim().toLowerCase())) : undefined;
    case "price":
      return filters.price.length ? sql`(${sql.join(filters.price.map(priceBucketCond), sql` OR `)})` : undefined;
    case "board":
      return filters.board.length ? inList(sql`${community_posts.board_basis}`, filters.board) : undefined;
    case "who":
      return filters.who.length ? inList(sql`${community_posts.who_for}`, filters.who) : undefined;
    case "from":
      return filters.from.length ? inList(fromExpr, filters.from) : undefined;
  }
}

export const FEED_DIMENSIONS: readonly FeedDimension[] = ["when", "regions", "dests", "price", "board", "who", "from"];

/**
 * Every active filter condition EXCEPT the skipped dimension (a facet counts with all the other filters applied, not its own),
 * plus the search text and the older destination-contains filter.
 */
export function feedConds(filters: CommunityFeedFilters, skip?: FeedDimension, now?: Date): SQL[] {
  const conds: SQL[] = [];
  for (const dim of FEED_DIMENSIONS) {
    if (dim === skip) continue;
    const cond = dimensionCond(filters, dim, now);
    if (cond) conds.push(cond);
  }
  if (filters.q) conds.push(feedSearchCond(filters.q));
  if (filters.destination) conds.push(sql`LOWER(COALESCE(${community_posts.destination}, '')) LIKE ${likePattern(filters.destination)}`);
  return conds;
}
