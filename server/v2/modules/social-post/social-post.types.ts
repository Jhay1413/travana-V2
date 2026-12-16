import type { OnlySocialsTarget, PostImage, TravelDeal } from "@shared/schema";

export interface OnlySocialsMediaContent {
  id: number;
  uuid: string;
  name: string;
  mime_type: string;
  type: string;
  url: string;
  thumb_url: string;
  is_video: boolean;
  created_at: string;
}

export interface OnlySocialsPostContent {
  body: string;
  media: OnlySocialsMediaContent[];
  url: string;
}

export interface OnlySocialsPostVersion {
  account_id: number;
  is_original: boolean;
  content: OnlySocialsPostContent[];
  options: Record<string, unknown>;
}

export interface OnlySocialsPost {
  id: number;
  uuid: string;
  name: string;
  hexColor: string;
  status: string;
  /** "YYYY-MM-DD HH:mm:ss" in UTC; null when the post has no publish time. */
  scheduled_at: string | null;
  versions: OnlySocialsPostVersion[];
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface OnlySocialsMediaUploadResponse {
  id: number;
  uuid: string;
  name: string;
  mime_type: string;
  type: string;
  url: string;
  thumb_url: string;
  is_video: boolean;
  created_at: string;
}

/** Org-scoped branding used to fill in the "To Book" contact block of a generated post. */
export interface OrgSocialContact {
  businessName: string | null;
  phone: string | null;
  website: string | null;
  instagramUrl: string | null;
}

/** Raw org row (name + generic settings blob) used to derive an OrgSocialContact. */
export interface OrganizationBranding {
  name: string;
  settings: Record<string, unknown>;
}

export type SocialPlatform = "facebook" | "instagram" | "other";

/** One connected account from OnlySocials' GET /{workspace}/accounts. */
export interface OnlySocialsAccount {
  id: number;
  uuid: string;
  name: string;
  username: string | null;
  image: string | null;
  /** Raw provider string from OnlySocials (e.g. "facebook_page"). */
  provider: string;
  platform: SocialPlatform;
  authorized: boolean;
}

/** An account a post is published to. */
export interface OnlySocialsPublishTarget {
  accountId: number;
  platform: SocialPlatform;
}

/** Whitelisted fields of PATCH /social-posts/:id. */
export interface UpdateSocialPostInput {
  /** Internal card name (staff only, never posted); general posts only. */
  title?: string;
  post?: string;
  /** Ordered gallery/URL photos to remember on the draft (applied at the next schedule; never pushed to OnlySocials). */
  postImages?: PostImage[];
  /**
   * The cover (first ticked photo) the editor loaded with, null when it had none. The quote's cover is swapped only
   * when the new first ticked photo differs from it; absent (an older client) means never swap.
   */
  postImagesBaselineCover?: string | null;
  accountIds?: number[];
  /**
   * Wall-clock "YYYY-MM-DDTHH:mm" of the post's existing publish time. Never stored: only re-sent to OnlySocials
   * so a text edit of a pending post keeps its time.
   */
  postScheduleLocal?: string;
}

/** Derived status of a general post (never stored): from onlySocialsId / postSchedule. */
export type GeneralPostStatus = "draft" | "scheduled" | "posted";

export const GENERAL_POST_STATUSES = ["draft", "scheduled", "posted"] as const satisfies readonly GeneralPostStatus[];

/** Largest image a general post accepts (matches the 20 MB multer cap used for social uploads). */
export const GENERAL_POST_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const GENERAL_POST_MAX_UPLOAD_FILES = 10;

/** Body of POST /social-posts. */
export interface CreateGeneralPostInput {
  /** Staff-only card name, never posted. */
  title?: string;
  post?: string;
}

/** What the repository stamps on a new general post. */
export interface NewGeneralPost {
  title: string;
  post: string;
  orgId: string;
  branchId: string | null;
  createdBy: string | null;
  /** Photos the post starts with (a copy of a community post); omitted = none saved. */
  postImages?: PostImage[] | null;
  /** The community post this one is a copy of; omitted = not a copy. */
  communityPostId?: string | null;
  /** The source's content_updated_at as read when the copy was made (what a later change is compared with). */
  communitySourceContentAt?: Date | null;
}

/** Result of copying a community post into an agency's social posts. */
export interface CommunityCopyResult {
  deal: TravelDeal;
  /** True when the shop already had a copy: nothing was created. */
  alreadyAdded: boolean;
  /** True when the AI could not write part of the text (fixed wording used) or the text could not be built (blank draft). */
  generationFailed: boolean;
}

/**
 * Set on a copy of a community post when its source has moved on since the copy was made:
 * "changed" = the scraper changed the deal content afterwards, "withdrawn" = the source was withdrawn or hidden.
 * The copy itself is never touched.
 */
export type CommunitySourceWarning = "changed" | "withdrawn";

export interface GeneralPostFilters {
  /** 0-based page index. */
  page: number;
  limit: number;
  status?: GeneralPostStatus;
  search?: string;
  /** ISO datetimes bounding postSchedule (inclusive). */
  from?: string;
  to?: string;
}

export interface GeneralPostStatusCounts {
  total: number;
  draft: number;
  scheduled: number;
  posted: number;
}

/** Repository row of the general-post list (card data). */
export interface GeneralPostListRow {
  id: string;
  title: string;
  post: string;
  post_images: PostImage[] | null;
  onlySocialsId: string | null;
  postSchedule: Date | null;
  only_socials_targets: OnlySocialsTarget[] | null;
  created_at: Date | null;
  created_by: string | null;
  creator_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  /** The community post this card was copied from; null for every other general post. */
  community_post_id: string | null;
  /** Null unless this is a community copy whose source changed or was withdrawn. */
  communitySourceWarning: CommunitySourceWarning | null;
}

/** A general-post card as the API returns it. */
export interface GeneralPostListItem extends GeneralPostListRow {
  isGeneralPost: true;
  status: GeneralPostStatus;
}

export interface GeneralPostPage {
  items: GeneralPostListItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

/** One file the client wants to upload for a general post. */
export interface PresignGeneralPostImageInput {
  filename: string;
  contentType: string;
  /** Declared size in bytes, checked against the cap. */
  size: number;
}

export interface PresignGeneralPostImageResult {
  /** PUT the raw file here (Content-Type header must equal contentType). */
  uploadUrl: string;
  key: string;
  /** Durable URL to store in post_images. */
  proxyUrl: string;
}
