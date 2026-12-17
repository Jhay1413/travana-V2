import { sql, type SQL } from "drizzle-orm";
import { community_posts, travel_deal } from "@shared/schema";

/**
 * Set on a copy of a community post when its source has moved on since the copy was made:
 * "changed" = the scraper changed the deal content afterwards, "withdrawn" = the source was withdrawn or hidden.
 * The copy itself is never touched.
 */
export type CommunitySourceWarning = "changed" | "withdrawn";

/**
 * The warning of a community copy, as a SELECT expression. The query must LEFT JOIN community_posts on
 * travel_deal.community_post_id. Only a community copy can carry one (no joined post = NULL).
 */
export function communitySourceWarningSql(): SQL<CommunitySourceWarning | null> {
  return sql<CommunitySourceWarning | null>`(CASE
    WHEN ${community_posts.id} IS NULL THEN NULL
    WHEN ${community_posts.status} <> 'active' THEN 'withdrawn'
    WHEN date_trunc('milliseconds', ${community_posts.content_updated_at}) > COALESCE(${travel_deal.community_source_content_at}, ${travel_deal.created_at}) THEN 'changed'
    ELSE NULL END)`;
}
