import { z } from "zod";
import { COMMUNITY_POST_STATUSES } from "@shared/schema";
import {
  COMMUNITY_ADDED_FILTERS,
  COMMUNITY_DEFAULT_PAGE_SIZE,
  COMMUNITY_MAX_PAGE_SIZE,
  type CommunityPostAdminFilters,
  type CommunityPostListFilters,
} from "./community-post.types";

const pageField = z.coerce.number().int().min(1).max(100_000).optional();
const pageSizeField = z.coerce.number().int().min(1).max(COMMUNITY_MAX_PAGE_SIZE).optional();
const searchField = z.string().trim().max(100).optional();

const listQuery = z.object({
  page: pageField,
  pageSize: pageSizeField,
  search: searchField,
  destination: z.string().trim().max(100).optional(),
  added: z.enum(COMMUNITY_ADDED_FILTERS).optional(),
});

export const listCommunityPostsSchema = z.object({ query: listQuery });

export const communityPostIdSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

/** Query -> typed filters (defaults: page 1, 24 per page, added=all). Assumes the validator already passed. */
export function parseCommunityListQuery(query: unknown): CommunityPostListFilters {
  const q = listQuery.parse(query);
  return {
    page: q.page ?? 1,
    pageSize: q.pageSize ?? COMMUNITY_DEFAULT_PAGE_SIZE,
    search: q.search || undefined,
    destination: q.destination || undefined,
    added: q.added ?? "all",
  };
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
