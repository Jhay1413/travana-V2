import type { CommunityPostStatus } from "@shared/schema";

export const COMMUNITY_ADDED_FILTERS = ["all", "added", "not_added"] as const;
export type CommunityAddedFilter = (typeof COMMUNITY_ADDED_FILTERS)[number];

export const COMMUNITY_DEFAULT_PAGE_SIZE = 24;
export const COMMUNITY_MAX_PAGE_SIZE = 100;

export interface CommunityPostListFilters {
  /** 1-based page number. */
  page: number;
  pageSize: number;
  search?: string;
  /** Case-insensitive "contains" match on the destination. */
  destination?: string;
  added: CommunityAddedFilter;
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
}

/** One staff row as the repository returns it (the staff view is built from this). */
export interface CommunityPostRow extends CommunityPostCardRow {
  /** The caller's own SHOP copy of this post (their agency + shop slot, any role); never another shop's or agency's. */
  added_post_id: string | null;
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
  /** The caller's own copy in their agency/shop, else null. Never another agency's or shop's. */
  addedPostId: string | null;
}

export interface CommunityPostPage {
  items: CommunityPostItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AddToSocialResult {
  postId: string;
  alreadyAdded: boolean;
  /** True when the AI could not write part of the text (fixed wording used) or the draft was created blank. */
  generationFailed: boolean;
}

export interface CommunityPostAdminFilters {
  page: number;
  pageSize: number;
  search?: string;
  status?: CommunityPostStatus;
}

export interface CommunityPostAdminRow extends CommunityPostCardRow {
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
