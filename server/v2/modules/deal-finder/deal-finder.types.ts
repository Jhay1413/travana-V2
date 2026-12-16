import type { CommunityPostImage } from "@shared/schema";

export const DEAL_FINDER_DEFAULT_PAGE_SIZE = 24;
export const DEAL_FINDER_MAX_PAGE_SIZE = 100;
export const DEAL_FINDER_OWNERS = ["all", "mine"] as const;
export type DealFinderOwner = (typeof DEAL_FINDER_OWNERS)[number];

export interface DealFinderFeedFilters {
  page: number;
  pageSize: number;
  search?: string;
  /** Case-insensitive "contains" match on the destination. */
  destination?: string;
  owner: DealFinderOwner;
}

/** The cleaned deal part of a Deal finder's save (HTML stripped, trimmed, defaults applied). */
export interface DealFinderDealInput {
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
  /** Decimal string with two places. */
  price: string | null;
  priceBasis: "pp" | "total" | null;
  currency: string;
  dealUrl: string | null;
  hashtags: string[];
}

/** POST / PUT body of a Deal finder's deal. */
export interface DealFinderPostInput {
  deal: DealFinderDealInput;
  /** Ordered, unique: our proxy URL for a public key, or an http(s) URL. */
  images: string[];
  /** The full quote form values, kept so Edit reopens the same form. */
  formValues: Record<string, unknown>;
}

/** The columns a Deal finder save writes besides ids and status. */
export interface DealFinderPostColumns {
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
  price_basis: "pp" | "total" | null;
  currency: string;
  deal_url: string | null;
  hashtags: string[];
  images: CommunityPostImage[];
  source_image_urls: string[];
  form_values: Record<string, unknown>;
}

export interface DealFinderFeedItem {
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
  travelDate: string | null;
  price: string | null;
  priceBasis: "pp" | "total" | null;
  currency: string;
  dealUrl: string | null;
  images: { url: string }[];
  createdAt: string;
  mine: boolean;
  /** "hidden" only ever appears on the caller's own posts. */
  status: "active" | "hidden";
}

export interface DealFinderPost extends DealFinderFeedItem {
  mine: true;
  hashtags: string[];
  contentUpdatedAt: string;
  updatedAt: string;
  formValues: Record<string, unknown> | null;
}

export interface DealFinderFeedPage {
  items: DealFinderFeedItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DealFinderUpdateResult {
  post: DealFinderPost;
  contentChanged: boolean;
}

export interface DealFinderRemoveResult {
  id: string;
  status: "withdrawn" | "hidden";
  withdrawnAt: string;
}

export interface DealFinderPresignResult {
  uploadUrl: string;
  key: string;
  proxyUrl: string;
}

export interface DealFinderTourOperatorOption {
  id: string;
  linkId: null;
  name: string;
  logo_url: string | null;
  code: string | null;
  commission_percentage: null;
  balance_due_weeks: null;
  is_active: true;
}

export interface DealFinderSupplierOption {
  supplierKey: string;
  supplierName: string;
  isActive: true;
}

/** Super Admin list row of a Deal finder account. */
export interface DealFinderAccountRow {
  id: string;
  name: string;
  email: string;
  banned: boolean;
  createdAt: Date;
  lastActiveAt: Date | null;
  postCount: number;
}

export interface DealFinderAccountItem {
  id: string;
  name: string;
  email: string;
  banned: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  postCount: number;
}

export interface CreateDealFinderInput {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}
