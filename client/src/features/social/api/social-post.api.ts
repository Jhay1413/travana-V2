import axiosClient from "@/api/client/axios-client";
import { SOCIAL_POST_ENDPOINTS } from "@/api/endpoints";
import type { PostImage } from "@shared/schema";

export type { PostImage };

export interface UploadedMedia {
  id: number;
  url: string;
  thumb_url: string;
  name: string;
}

export interface GeneratePostParams {
  quoteId: string;
  title: string;
  destination: string;
  nights: number;
  boardBasis?: string;
  departureAirport?: string;
  transferType?: string;
  salesPrice?: string;
  pricePerPerson?: string;
  travelDate: string;
  quoteType?: string;
  lodgeName?: string;
  parkName?: string;
  parkLocation?: string;
  tourOperator?: string;
}

/** Set on a general post copied from a Community post whose source has since changed or been withdrawn. */
export type CommunitySourceWarning = "changed" | "withdrawn";

export interface TravelDeal {
  id: string;
  communitySourceWarning?: CommunitySourceWarning | null;
  title: string;
  subtitle: string | null;
  post: string;
  resortSummary: string | null;
  hashtags: string[];
  travelDate: string | null;
  nights: number | null;
  boardBasis: string | null;
  departureAirport: string | null;
  postSchedule: string | null;
  onlySocialsId: string | null;
  /** Accounts the post was scheduled to; null = legacy single Facebook Page. */
  only_socials_targets: { accountId: number; platform: string }[] | null;
  /** Gallery photos saved with the draft (order + ticks); null = nothing saved yet. */
  post_images: PostImage[] | null;
  luggageTransfers: string | null;
  price: string | null;
  /** null for a general post (no quote). */
  quote_id: string | null;
  created_at: string;
}

export type GeneralPostStatus = "draft" | "scheduled" | "posted";

/** One general-post card as GET /social-posts/general returns it. */
export interface GeneralPostItem {
  id: string;
  title: string;
  post: string;
  post_images: PostImage[] | null;
  onlySocialsId: string | null;
  postSchedule: string | null;
  only_socials_targets: { accountId: number; platform: string }[] | null;
  created_at: string | null;
  created_by: string | null;
  creator_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  isGeneralPost: true;
  status: GeneralPostStatus;
  communitySourceWarning?: CommunitySourceWarning | null;
  /** Set when the post was copied from a Community post. */
  community_post_id?: string | null;
}

export interface GeneralPostPage {
  items: GeneralPostItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface GeneralPostStatusCounts {
  total: number;
  draft: number;
  scheduled: number;
  posted: number;
}

export interface GeneralPostListParams {
  /** 0-based. */
  page: number;
  limit: number;
  status?: GeneralPostStatus;
  search?: string;
  /** ISO bounds on the schedule time. */
  from?: string;
  to?: string;
}

export interface GeneralPostCountsParams {
  search?: string;
  from?: string;
  to?: string;
}

/** Body of POST /social-posts: both fields optional. */
export interface CreateGeneralPostInput {
  title?: string;
  post?: string;
}

export interface PresignFileInput {
  filename: string;
  contentType: string;
  size: number;
}

export interface PresignedUpload {
  uploadUrl: string;
  key: string;
  proxyUrl: string;
}

export interface AutoUpscaleSize {
  w: number;
  h: number;
}

export interface AutoUpscaledImage {
  /** Quote image url, or the uploaded file's name. */
  originalUrl: string;
  resultUrl: string;
  from: AutoUpscaleSize | null;
  to: AutoUpscaleSize | null;
  /** False when the image was only cropped (already large enough). */
  upscaled: boolean;
}

export type AutoUpscaleSkipReason = "already_formatted" | "reused_previous" | "failed" | "cap_reached" | "timeout";

export interface AutoUpscaleSkipped {
  originalUrl: string;
  reason: AutoUpscaleSkipReason;
  message?: string;
}

/** What the server's automatic 1080×1080 formatting did while scheduling. */
export interface AutoUpscaleSummary {
  upscaled: AutoUpscaledImage[];
  skipped: AutoUpscaleSkipped[];
}

/** Schedule/reschedule responses: the deal plus any quote-image URLs that
 * failed to upload to OnlySocials (the post is still scheduled without them). */
export interface SchedulePostResult extends TravelDeal {
  failedImageUrls?: string[];
  autoUpscale?: AutoUpscaleSummary;
}

/** Upscaling runs inside the request, so scheduling can take minutes. */
const SCHEDULE_TIMEOUT_MS = 240_000;

export interface QuoteImageSource {
  url: string;
  name: string;
  source: "accommodation" | "lodge" | "park" | "cottage" | "quote";
  isPrimary: boolean;
}

/** The only fields PATCH /social-posts/:id accepts. */
export interface UpdatePostInput {
  /** Internal card name; general posts only. */
  title?: string;
  post?: string;
  accountIds?: number[];
  /** Ordered gallery photos to remember on a draft; applied at the next schedule, never sent to OnlySocials. */
  postImages?: PostImage[];
  /** The cover (first ticked photo) the editor loaded with; the quote's cover is swapped only when the new one differs. */
  postImagesBaselineCover?: string | null;
  /** Wall-clock "YYYY-MM-DDTHH:mm" of a pending post's stored schedule; never stored, only re-sent to OnlySocials. */
  postScheduleLocal?: string;
}

/** What queueing background formatting did, per requested gallery image (urls; queued jobs are summarised by count). */
export interface PreformatResult {
  queued: { id: string; originalUrl: string }[];
  alreadyDone: string[];
  alreadyActive: string[];
  ignored: string[];
  capReached: string[];
}

export const socialPostApi = {
  createGeneral: async (data: CreateGeneralPostInput): Promise<TravelDeal> => {
    const { data: res } = await axiosClient.post<TravelDeal>(SOCIAL_POST_ENDPOINTS.create, data);
    return res;
  },

  listGeneral: async (params: GeneralPostListParams): Promise<GeneralPostPage> => {
    const { data: res } = await axiosClient.get<GeneralPostPage>(SOCIAL_POST_ENDPOINTS.generalList, { params });
    return res;
  },

  /** One general post in the list-item shape; the server answers 404 for a post outside the caller's scope. */
  getGeneral: async (id: string): Promise<GeneralPostItem> => {
    const { data: res } = await axiosClient.get<GeneralPostItem>(SOCIAL_POST_ENDPOINTS.generalDetail(id));
    return res;
  },

  generalStatusCounts: async (params: GeneralPostCountsParams): Promise<GeneralPostStatusCounts> => {
    const { data: res } = await axiosClient.get<GeneralPostStatusCounts>(SOCIAL_POST_ENDPOINTS.generalStatusCounts, { params });
    return res;
  },

  presignGeneralImages: async (files: PresignFileInput[]): Promise<PresignedUpload[]> => {
    const { data: res } = await axiosClient.post<PresignedUpload[]>(SOCIAL_POST_ENDPOINTS.generalPresign, { files });
    return res;
  },

  deleteGeneral: async (id: string): Promise<void> => {
    await axiosClient.delete(SOCIAL_POST_ENDPOINTS.remove(id));
  },

  generate: async (data: GeneratePostParams): Promise<TravelDeal> => {
    const { data: res } = await axiosClient.post<TravelDeal>("/api/v2/social-posts/generate", data);
    return res;
  },

  getByQuoteId: async (quoteId: string): Promise<TravelDeal | null> => {
    const { data: res } = await axiosClient.get<TravelDeal | null>(
      `/api/v2/social-posts/quote/${quoteId}`
    );
    return res;
  },

  update: async (id: string, data: UpdatePostInput): Promise<TravelDeal> => {
    const { data: res } = await axiosClient.patch<TravelDeal>(`/api/v2/social-posts/${id}`, data);
    return res;
  },

  scheduleOnOnlySocials: async (id: string, formData: FormData): Promise<SchedulePostResult> => {
    const { data: res } = await axiosClient.post<SchedulePostResult>(
      `/api/v2/social-posts/${id}/schedule`,
      formData,
      { headers: { "Content-Type": "multipart/form-data" }, timeout: SCHEDULE_TIMEOUT_MS }
    );
    return res;
  },

  rescheduleOnOnlySocials: async (id: string, formData: FormData): Promise<SchedulePostResult> => {
    const { data: res } = await axiosClient.put<SchedulePostResult>(
      `/api/v2/social-posts/${id}/reschedule`,
      formData,
      { headers: { "Content-Type": "multipart/form-data" }, timeout: SCHEDULE_TIMEOUT_MS }
    );
    return res;
  },

  unschedule: async (id: string): Promise<TravelDeal> => {
    const { data: res } = await axiosClient.delete<TravelDeal>(`/api/v2/social-posts/${id}/schedule`);
    return res;
  },

  uploadMedia: async (files: File[]): Promise<UploadedMedia[]> => {
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file));
    const { data: res } = await axiosClient.post<UploadedMedia[]>("/api/v2/social-posts/media/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res;
  },

  getMedia: async (id: string): Promise<{ media: UploadedMedia[]; postContent: string }> => {
    const { data: res } = await axiosClient.get<{ media: UploadedMedia[]; postContent: string }>(`/api/v2/social-posts/${id}/media`);
    return res;
  },

  /** Asks the server to format these gallery images in the background so scheduling can reuse the results. */
  preformatImages: async (quoteId: string, imageUrls: string[]): Promise<PreformatResult> => {
    const { data: res } = await axiosClient.post<PreformatResult>("/api/v2/image-upscale/jobs/preformat", { quoteId, imageUrls });
    return res;
  },

  getQuoteImages: async (quoteId: string): Promise<QuoteImageSource[]> => {
    const { data: res } = await axiosClient.get<QuoteImageSource[]>(`/api/v2/social-posts/quote/${quoteId}/images`);
    return res;
  },
};
