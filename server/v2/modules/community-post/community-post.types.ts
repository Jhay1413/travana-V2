import type { CommunityPostStatus } from "@shared/schema";
import type { CommunityPriceKey, CommunitySort, CommunityWhen } from "@shared/community/community-feed.contract";

export const COMMUNITY_ADDED_FILTERS = ["all", "added", "not_added"] as const;
export type CommunityAddedFilter = (typeof COMMUNITY_ADDED_FILTERS)[number];

export const COMMUNITY_DEFAULT_PAGE_SIZE = 24;
export const COMMUNITY_MAX_PAGE_SIZE = 100;

/**
 * The feed filters shared by the staff Community posts feed and the Deal finder feed (one query serves both).
 * Every list is "any of"; an empty list means no filter on that dimension.
 */
export interface CommunityFeedFilters {
  /** 1-based page number. */
  page: number;
  pageSize: number;
  /** Received-time tab (Europe/London); "week" = since Monday. */
  when: CommunityWhen;
  sort: CommunitySort;
  /** Tile keys (med, car, usa, uae, uk, lodge, cruise, other). */
  regions: string[];
  /** Destination names (case-insensitive exact match). */
  dests: string[];
  price: CommunityPriceKey[];
  board: string[];
  who: string[];
  /** "Flying from" values; "No flights" = no departure airport. */
  from: string[];
  /** Free-text search over title, subtitle, destination, country, hotel, caption, hook and the poster's name. */
  q?: string;
  /** Older "destination contains" filter, kept for the existing callers. */
  destination?: string;
}

export interface CommunityPostListFilters extends CommunityFeedFilters {
  added: CommunityAddedFilter;
}

export interface CommunityFacetValue {
  value: string;
  count: number;
}

/** Facet counts: each dimension counts with every OTHER active filter applied, not its own. */
export interface CommunityFacets {
  when: Record<CommunityWhen, number>;
  /** All 7 tiles in tile order (zero counts included); "other" is appended only when it has posts. */
  regions: { key: string; label: string; count: number }[];
  dests: CommunityFacetValue[];
  price: { key: CommunityPriceKey; label: string; count: number }[];
  board: CommunityFacetValue[];
  who: CommunityFacetValue[];
  from: CommunityFacetValue[];
}

export interface CommunitySummary {
  /** The unfiltered feed total for this caller. */
  all: number;
  /** Of those, received today (Europe/London). */
  newToday: number;
}

/** The columns every community card has, whoever asks. */
export interface CommunityPostCardRow {
  id: string;
  title: string;
  subtitle: string | null;
  destination: string | null;
  country: string | null;
  hotel_name: string | null;
  tour_operator: string | null;
  departure_airport: string | null;
  board_basis: string | null;
  nights: number | null;
  travel_date: string | null;
  price: string | null;
  price_basis: string | null;
  currency: string;
  deal_url: string | null;
  images: { url: string; sourceUrl: string }[];
  created_at: Date;
  /** Stored tile (NOT NULL, default "other"). */
  region: string;
  hook: string | null;
  caption: string | null;
  who_for: string | null;
}

/** The figures the database derives per row: price per person, received today (London), and the poster's name. */
export interface CommunityPostDerivedRow {
  /** Decimal string ("499.00"): the price for "pp", half of it for "total". */
  price_per_person: string | null;
  is_new: boolean;
  /** The Deal finder's name; null for scraper posts. */
  poster_name: string | null;
}

/** One staff row as the repository returns it (the staff view is built from this). */
export interface CommunityPostRow extends CommunityPostCardRow, CommunityPostDerivedRow {
  /** The caller's own SHOP copy of this post (their agency + shop slot, any role); never another shop's or agency's. */
  added_post_id: string | null;
  /** The quote of that copy; null when there is no copy or it is a legacy general-post copy. */
  added_quote_id: string | null;
}

/** A community post card as the staff API returns it. */
export interface CommunityPostItem {
  id: string;
  title: string;
  subtitle: string | null;
  destination: string | null;
  country: string | null;
  hotelName: string | null;
  tourOperator: string | null;
  departureAirport: string | null;
  boardBasis: string | null;
  nights: number | null;
  /** YYYY-MM-DD. */
  travelDate: string | null;
  /** Decimal string ("1234.00"). */
  price: string | null;
  priceBasis: "pp" | "total" | null;
  currency: string;
  dealUrl: string | null;
  images: { url: string }[];
  /** ISO timestamp. */
  createdAt: string;
  /** The type tile key (med, car, usa, uae, uk, lodge, cruise, other) and its label. */
  region: string;
  regionLabel: string;
  hook: string | null;
  caption: string | null;
  whoFor: string | null;
  /** The Deal finder who posted it; null for scraper posts ("Travana deals" on the card). */
  posterName: string | null;
  /** Decimal string: the price for per person, half of it for a total. */
  pricePerPerson: string | null;
  /** Received today (Europe/London). */
  isNew: boolean;
  /** The caller's own copy in their agency/shop, else null. Never another agency's or shop's. */
  addedPostId: string | null;
  /** The quote of the caller's own copy (open it in the Social Posts editor); null when not added or a legacy general-post copy. */
  addedQuoteId: string | null;
}

export interface CommunityPostPage {
  items: CommunityPostItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Facet counts and the summary are computed on page 1 only: page > 1 returns null (keep the ones from page 1). */
  facets: CommunityFacets | null;
  summary: CommunitySummary | null;
}

export interface AddToSocialResult {
  /** The travel deal (the social post) id. */
  postId: string;
  /** The social quote to open in the editor; null only for a legacy general-post copy returned as alreadyAdded. */
  quoteId: string | null;
  alreadyAdded: boolean;
  /** True when the AI could not write part of the text (fixed wording used) or the post was created blank. */
  generationFailed: boolean;
  /** Plain-English things the agent should check (an unmatched tour operator, a skipped photo, assumed nights...). */
  warnings: string[];
}

export interface CommunityPostAdminFilters {
  page: number;
  pageSize: number;
  search?: string;
  status?: CommunityPostStatus;
}

export interface CommunityPostAdminRow extends CommunityPostCardRow, CommunityPostDerivedRow {
  external_id: string;
  source: string;
  status: CommunityPostStatus;
  content_updated_at: Date;
  updated_at: Date;
  /** How many agency copies exist across the platform. */
  added_count: number;
  /** Name of the Deal finder who added the post; null for scraper posts. */
  creator_name: string | null;
}

export interface CommunityPostAdminItem extends CommunityPostItem {
  externalId: string;
  source: string;
  status: CommunityPostStatus;
  contentUpdatedAt: string;
  updatedAt: string;
  addedCount: number;
  /** The Deal finder who added the post; null for scraper posts. */
  creatorName: string | null;
}

export interface CommunityPostAdminPage {
  items: CommunityPostAdminItem[];
  total: number;
  page: number;
  pageSize: number;
}
