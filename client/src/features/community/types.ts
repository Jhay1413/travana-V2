import type { CommunityPriceKey, CommunitySort, CommunityWhen, CommunityWhoFor } from "@shared/community/community-feed.contract";

export type CommunityPriceBasis = "pp" | "total";

export interface CommunityPostImage {
  url: string;
}

/** One Community post as GET /community-posts returns it: deal data only, no text. */
export interface CommunityPost {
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
  /** "YYYY-MM-DD" */
  travelDate: string | null;
  price: string | null;
  priceBasis: CommunityPriceBasis | null;
  currency: string;
  dealUrl: string | null;
  images: CommunityPostImage[];
  createdAt: string;
  /** The caller's own social post made from this deal, null when not added yet. */
  addedPostId: string | null;
  /** The caller's social QUOTE made from this deal (preferred link); null when none. */
  addedQuoteId: string | null;
  /** Holiday type tile: "med" | "car" | "usa" | "uae" | "uk" | "lodge" | "cruise" | "other". */
  region: string;
  regionLabel: string;
  /** Short headline tag ("Price drop"), free text up to 40 characters. */
  hook: string | null;
  caption: string | null;
  whoFor: CommunityWhoFor | null;
  /** The deal finder's name, null for a scraped deal. */
  posterName: string | null;
  /** Price per person (the 2-adult rule applied for totals), null when there is no price. */
  pricePerPerson: string | null;
  /** Received today (London). */
  isNew: boolean;
}

// Keys and values shared with the server, so the two sides can't drift.
export type { CommunityPriceKey, CommunitySort, CommunityWhen, CommunityWhoFor } from "@shared/community/community-feed.contract";

export interface CommunityFacetValue {
  value: string;
  count: number;
}

export interface CommunityRegionFacet {
  key: string;
  label: string;
  count: number;
}

export interface CommunityPriceFacet {
  key: CommunityPriceKey;
  label: string;
  count: number;
}

/** Counts for the filter panel; each dimension's counts apply every OTHER active filter. */
export interface CommunityFacets {
  when: { today: number; yesterday: number; week: number; all: number };
  regions: CommunityRegionFacet[];
  dests: CommunityFacetValue[];
  price: CommunityPriceFacet[];
  board: CommunityFacetValue[];
  who: CommunityFacetValue[];
  from: CommunityFacetValue[];
}

export interface CommunitySummary {
  /** The whole unfiltered feed. */
  all: number;
  newToday: number;
}

export interface CommunityPostPage {
  items: CommunityPost[];
  total: number;
  page: number;
  pageSize: number;
  /** Only on page 1 (null for later pages): read them from the first page. */
  facets: CommunityFacets | null;
  summary: CommunitySummary | null;
}

export type CommunityAddedFilter = "all" | "added" | "not_added";

/** The feed filters shared by the staff board and the deal finder board (everything but the paging). */
export interface CommunityFeedFilters {
  when?: CommunityWhen;
  regions?: string[];
  dests?: string[];
  price?: CommunityPriceKey[];
  board?: string[];
  who?: string[];
  from?: string[];
  q?: string;
  sort?: CommunitySort;
}

export interface CommunityListParams extends CommunityFeedFilters {
  /** 1-based. */
  page: number;
  pageSize: number;
  added?: CommunityAddedFilter;
}

export interface AddToSocialResult {
  /** The travel deal (post) id. */
  postId: string;
  /** The social quote to open; null only for a legacy general copy returned as alreadyAdded. */
  quoteId: string | null;
  alreadyAdded: boolean;
  /** True when the post was made but its text could not be written automatically. */
  generationFailed: boolean;
  /** Things the server left out or changed, e.g. "Tour operator X isn't in your list, so it was left blank". */
  warnings: string[];
}

// ── "View details" popup: GET /community-posts/:id/details (catalogue ids already shown as names) ─────────

export interface CommunityAirportDetail {
  code: string;
  name: string;
}

export interface CommunityFlightLegDetail {
  from: CommunityAirportDetail | null;
  to: CommunityAirportDetail | null;
  /** "YYYY-MM-DD" */
  departDate: string | null;
  /** "HH:mm" */
  departTime: string | null;
  arriveDate: string | null;
  arriveTime: string | null;
  flightNumber: string | null;
}

export interface CommunityStayDetail {
  hotelName: string | null;
  starRating: number | null;
  resort: string | null;
  destination: string | null;
  country: string | null;
  boardBasis: string | null;
  roomType: string | null;
  checkInDate: string | null;
  checkInTime: string | null;
}

export interface CommunityCruiseDetail {
  title: string | null;
  line: string | null;
  ship: string | null;
  sailingDate: string | null;
  cabinType: string | null;
  embarkation: string | null;
  debarkation: string | null;
  extras: string | null;
  cruiseOnly: boolean;
  preStayNights: number;
  postStayNights: number;
  itinerary: { day: number; description: string; subDescription: string | null }[];
}

export interface CommunityLodgeDetail {
  parkName: string | null;
  parkLocation: string | null;
  lodgeName: string | null;
  sleeps: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  pets: number;
}

export interface CommunityPostDetails {
  id: string;
  packageType: string | null;
  tourOperator: string | null;
  travelDate: string | null;
  returnDate: string | null;
  nights: number | null;
  travellers: { adults: number; children: number; infants: number } | null;
  transferType: string | null;
  flightMeals: boolean | null;
  stay: CommunityStayDetail | null;
  flights: { outbound: CommunityFlightLegDetail[]; inbound: CommunityFlightLegDetail[] } | null;
  cruise: CommunityCruiseDetail | null;
  lodge: CommunityLodgeDetail | null;
}

export type CommunityAdminStatus = "active" | "hidden" | "withdrawn";

/** One row of the Super Admin list: the post plus its status (no per-agency added state). */
export type AdminCommunityPost = Omit<
  CommunityPost,
  "addedPostId" | "addedQuoteId" | "region" | "regionLabel" | "hook" | "caption" | "whoFor" | "posterName" | "pricePerPerson" | "isNew"
> & {
  /** Who added it, for a deal finder's post. Absent for a scraped one. */
  creatorName?: string | null;
  status: CommunityAdminStatus;
  externalId: string;
  source: string;
  contentUpdatedAt: string;
  updatedAt: string;
  /** How many shops have added this post to their Social Posts. */
  addedCount: number;
};

/** What PATCH /platform-admin/community-posts/:id answers with. */
export interface AdminStatusResult {
  id: string;
  status: CommunityAdminStatus;
}

export interface AdminCommunityPostPage {
  items: AdminCommunityPost[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminCommunityListParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: CommunityAdminStatus;
}

export type CommunityImportOutcome = "created" | "updated" | "ignored" | "failed";

/** One deal of a JSON import, as the server reports it. */
export interface CommunityImportRow {
  index: number;
  externalId: string | null;
  title: string | null;
  outcome: CommunityImportOutcome;
  error?: string;
  warnings: string[];
}

export interface CommunityImportTotals {
  received: number;
  created: number;
  updated: number;
  ignored: number;
  failed: number;
}

/** What POST /platform-admin/community-posts/import answers with. */
export interface CommunityImportResult {
  results: CommunityImportRow[];
  totals: CommunityImportTotals;
}

/** The only statuses the Super Admin can set. */
export type CommunitySettableStatus = "active" | "hidden";

// ── Deal finder (no agency): adding, editing and removing their own deals ─────────────────────────────

/** A card on the deal finder board. `status` is "hidden" only on the finder's own post that Super Admin hid. */
export type DealFinderFeedItem = Omit<CommunityPost, "addedPostId" | "addedQuoteId"> & {
  mine: boolean;
  status: "active" | "hidden";
};

/** One of the finder's own posts, with everything the Edit form needs to reopen. */
export type DealFinderPost = DealFinderFeedItem & {
  mine: true;
  hashtags: string[];
  contentUpdatedAt: string;
  updatedAt: string;
  /** The full quote form as saved, so Edit reopens exactly as it was. Null for a post that has none. */
  formValues: Record<string, unknown> | null;
};

export interface DealFinderPostPage {
  items: DealFinderFeedItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Only on page 1 (null for later pages). */
  facets: CommunityFacets | null;
  summary: CommunitySummary | null;
}

export type DealFinderOwner = "all" | "mine";

export interface DealFinderListParams extends CommunityFeedFilters {
  /** 1-based. */
  page: number;
  pageSize: number;
  owner?: DealFinderOwner;
}

/** The card columns the server stores for a deal. Mirrors the server's DealFinderPostBody. */
export interface DealFinderDeal {
  title: string;
  subtitle: string | null;
  destination: string | null;
  country: string | null;
  hotelName: string | null;
  tourOperator: string | null;
  departureAirport: string | null;
  boardBasis: string | null;
  nights: number | null;
  /** "YYYY-MM-DD" */
  travelDate: string | null;
  price: number | null;
  priceBasis: CommunityPriceBasis | null;
  currency: string;
  dealUrl: string | null;
  hashtags: string[];
  /** Short headline tag, up to 40 characters. */
  hook: string | null;
  /** Up to 500 characters. */
  caption: string | null;
  whoFor: CommunityWhoFor | null;
  /** The form's holiday type NAME (the server derives the holiday-type tile from it). */
  holidayType: string | null;
}

/** Body of POST and PUT /deal-finder/posts. */
export interface DealFinderPostBody {
  deal: DealFinderDeal;
  /** Ordered: our own image URLs or http(s) URLs. */
  images: string[];
  formValues: Record<string, unknown>;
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

/** One row of the Super Admin "Deal finders" tab. */
export interface DealFinderAccount {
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

export interface DealFinderAccountResult {
  id: string;
  name: string;
  email: string;
}
