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
}

export interface CommunityPostPage {
  items: CommunityPost[];
  total: number;
  page: number;
  pageSize: number;
}

export type CommunityAddedFilter = "all" | "added" | "not_added";

export interface CommunityListParams {
  /** 1-based. */
  page: number;
  pageSize: number;
  search?: string;
  destination?: string;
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

export type CommunityAdminStatus = "active" | "hidden" | "withdrawn";

/** One row of the Super Admin list: the post plus its status (no per-agency added state). */
export type AdminCommunityPost = Omit<CommunityPost, "addedPostId" | "addedQuoteId"> & {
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
}

export type DealFinderOwner = "all" | "mine";

export interface DealFinderListParams {
  /** 1-based. */
  page: number;
  pageSize: number;
  search?: string;
  destination?: string;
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
