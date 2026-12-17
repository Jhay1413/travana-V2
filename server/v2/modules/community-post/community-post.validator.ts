import { z } from "zod";
import { COMMUNITY_POST_STATUSES } from "@shared/schema";
import { COMMUNITY_REGION_KEYS } from "@shared/community/community-region";
import { splitListParam, unescapeListValue } from "@shared/community/community-list-param";
import {
  COMMUNITY_PRICE_KEYS,
  COMMUNITY_SORT_KEYS,
  COMMUNITY_WHEN_KEYS,
  COMMUNITY_WHO_FOR,
  type CommunityPriceKey,
} from "@shared/community/community-feed.contract";
import {
  COMMUNITY_ADDED_FILTERS,
  COMMUNITY_DEFAULT_PAGE_SIZE,
  COMMUNITY_MAX_PAGE_SIZE,
  type CommunityFeedFilters,
  type CommunityPostAdminFilters,
  type CommunityPostListFilters,
} from "./community-post.types";

const pageField = z.coerce.number().int().min(1).max(100_000).optional();
const pageSizeField = z.coerce.number().int().min(1).max(COMMUNITY_MAX_PAGE_SIZE).optional();
const searchField = z.string().trim().max(100).optional();

const MAX_LIST_VALUES = 50;

/**
 * A list parameter: "a,b" (comma separated; a literal comma in a value is "\," and a backslash "\\", see
 * shared/community/community-list-param.ts) or a repeated key (?dests=a&dests=b, each one value). Values are trimmed, blanks
 * dropped, repeats removed; each at most 100 characters, at most 50 values.
 */
function listOf<T extends string = string>(allowed?: readonly T[]) {
  return z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((raw) => {
      if (raw === undefined) return [] as string[];
      // "a,b\,c" is two values (a comma inside a value is escaped as "\,", a backslash as "\\"); a repeated key is one value each.
      const parts = Array.isArray(raw) ? raw.map(unescapeListValue) : splitListParam(raw);
      return Array.from(new Set(parts.map((p) => p.trim()).filter(Boolean)));
    })
    .refine((values) => values.length <= MAX_LIST_VALUES && values.every((v) => v.length <= 100), "Too many or too long filter values")
    .refine((values) => !allowed || values.every((v) => (allowed as readonly string[]).includes(v)), "Unknown filter value")
    .transform((values) => values as T[]);
}

/** The feed query shared by GET /community-posts and GET /deal-finder/posts (the same params, defaults and limits). */
export const communityFeedQueryShape = {
  page: pageField,
  pageSize: pageSizeField,
  when: z.enum(COMMUNITY_WHEN_KEYS).optional(),
  sort: z.enum(COMMUNITY_SORT_KEYS).optional(),
  regions: listOf<string>([...COMMUNITY_REGION_KEYS, "other"]),
  dests: listOf(),
  price: listOf<CommunityPriceKey>(COMMUNITY_PRICE_KEYS),
  board: listOf(),
  who: listOf(COMMUNITY_WHO_FOR),
  from: listOf(),
  q: searchField,
  /** Older name of q, still accepted. */
  search: searchField,
  destination: z.string().trim().max(100).optional(),
};

const feedQuery = z.object(communityFeedQueryShape);
type FeedQuery = z.infer<typeof feedQuery>;

/** Parsed feed query -> typed filters (defaults: page 1, 24 per page, when=all, sort=new). */
export function toFeedFilters(q: FeedQuery, defaultPageSize: number): CommunityFeedFilters {
  return {
    page: q.page ?? 1,
    pageSize: q.pageSize ?? defaultPageSize,
    when: q.when ?? "all",
    sort: q.sort ?? "new",
    regions: q.regions,
    dests: q.dests,
    price: q.price,
    board: q.board,
    who: q.who,
    from: q.from,
    q: q.q || q.search || undefined,
    destination: q.destination || undefined,
  };
}

const listQuery = feedQuery.extend({ added: z.enum(COMMUNITY_ADDED_FILTERS).optional() });

export const listCommunityPostsSchema = z.object({ query: listQuery });

export const communityPostIdSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

/** Query -> typed filters (defaults: page 1, 24 per page, added=all). Assumes the validator already passed. */
export function parseCommunityListQuery(query: unknown): CommunityPostListFilters {
  const q = listQuery.parse(query);
  return { ...toFeedFilters(q, COMMUNITY_DEFAULT_PAGE_SIZE), added: q.added ?? "all" };
}

const adminListQuery = z.object({
  page: pageField,
  pageSize: pageSizeField,
  search: searchField,
  status: z.enum(COMMUNITY_POST_STATUSES).optional(),
});

export const adminListCommunityPostsSchema = z.object({ query: adminListQuery });

export function parseCommunityAdminListQuery(query: unknown): CommunityPostAdminFilters {
  const q = adminListQuery.parse(query);
  return { page: q.page ?? 1, pageSize: q.pageSize ?? COMMUNITY_DEFAULT_PAGE_SIZE, search: q.search || undefined, status: q.status };
}

/** A Super Admin can only hide or unhide; "withdrawn" belongs to the scraper. */
export const adminSetCommunityPostStatusSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ status: z.enum(["active", "hidden"]) }).strict(),
});
