import type { CommunityRegion } from "../community/community-region";

/**
 * Social posts board facets: GET /api/v2/quotes/free/board-facets.
 * Quote posts only (general posts have no type or destination; the client adds their own counts).
 * Every list counts with all the OTHER active filters applied, not its own, as on the Community posts board.
 */
export interface SocialBoardFacets {
  /** Quote posts matching every active filter. */
  total: number;
  /** all = every status. */
  statuses: { all: number; not_generated: number; draft: number; scheduled: number; posted: number };
  /** Every type in tile order, zeros included; "other" only when it has posts or is picked. */
  types: { key: CommunityRegion; label: string; count: number }[];
  /** Most posts first, then name. Picked places are always listed, with 0 when nothing matches. */
  dests: { value: string; count: number }[];
}

/**
 * Query params added to GET /quotes/free and used by /quotes/free/board-facets, next to the existing ones
 * (search, tags, socialStatus, scheduledOnly, scheduleFilter, rangeStart, rangeEnd, showOnPortal):
 *   types=med,usa      holiday types (OR)
 *   dests=Majorca      destinations (OR), escaped like the Community feed's list params
 *   featured=true      featured deals only
 */
export const SOCIAL_BOARD_PARAMS = { types: "types", dests: "dests", featured: "featured" } as const;
