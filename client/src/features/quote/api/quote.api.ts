import { joinListParam } from "@shared/community/community-list-param";
import { SOCIAL_BOARD_PARAMS, type SocialBoardFacets } from "@shared/social/social-board.contract";
import axiosClient from "@/api/client/axios-client";
import { QUOTE_ENDPOINTS } from "@/api/endpoints";
import type { Quote, CreateQuoteData, QuoteFilters, PortalStatus, EnrichedQuote } from "@/features/quote/types";
import { buildEngagementParams, type QuoteEngagementScope } from "./engagement-params";

interface FreeQuotesResponse {
  quotes: any[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export type SocialStatusFilter = "not_generated" | "draft" | "scheduled" | "posted";

export interface FreeQuoteStatusCounts {
  total: number;
  not_generated: number;
  draft: number;
  scheduled: number;
  posted: number;
}

/** Type, destination and featured filters of the Social posts board. */
export interface BoardListFilters {
  types?: string[];
  dests?: string[];
  featured?: boolean;
}

/** The board facets take the free-quote list's filters. */
export interface BoardFacetParams extends BoardListFilters {
  search?: string;
  tags?: string[];
  socialStatus?: SocialStatusFilter;
  /** True only for a date filter; the schedule params are sent with it. */
  scheduledOnly?: boolean;
  scheduleFilter?: string;
  rangeStart?: string;
  rangeEnd?: string;
  showOnPortal?: boolean;
}

function setBoardFilters(params: URLSearchParams, { types, dests, featured }: BoardListFilters): void {
  if (types?.length) params.set(SOCIAL_BOARD_PARAMS.types, joinListParam(types));
  if (dests?.length) params.set(SOCIAL_BOARD_PARAMS.dests, joinListParam(dests));
  if (featured) params.set(SOCIAL_BOARD_PARAMS.featured, "true");
}

export const quoteApi = {
  getAll: async (filters?: QuoteFilters): Promise<Quote[]> => {
    const params = new URLSearchParams();
    if (filters?.status) params.append("status", filters.status);
    if (filters?.transactionId) params.append("transactionId", filters.transactionId);
    const query = params.toString();
    const { data } = await axiosClient.get<Quote[]>(`/api/v2/quotes${query ? `?${query}` : ""}`);
    return data;
  },

  getFreeQuotes: async (page: number = 0, pageSize: number = 12, scheduledOnly = false, scheduleFilter = "none", search = "", rangeStart = "", rangeEnd = "", unscheduledOnly = false, showOnPortal = false, portalStatus: PortalStatus = "all", tags: string[] = [], socialStatus?: SocialStatusFilter, boardFilters: BoardListFilters = {}): Promise<FreeQuotesResponse> => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (scheduledOnly) params.set("scheduledOnly", "true");
    if (scheduledOnly && scheduleFilter !== "none") params.set("scheduleFilter", scheduleFilter);
    if (scheduledOnly && rangeStart) params.set("rangeStart", rangeStart);
    if (scheduledOnly && rangeEnd) params.set("rangeEnd", rangeEnd);
    if (unscheduledOnly) params.set("unscheduledOnly", "true");
    if (showOnPortal) params.set("showOnPortal", "true");
    if (showOnPortal && portalStatus !== "all") params.set("portalStatus", portalStatus);
    if (search) params.set("search", search);
    if (tags.length > 0) params.set("tags", tags.join(","));
    if (socialStatus) params.set("socialStatus", socialStatus);
    setBoardFilters(params, boardFilters);
    const { data } = await axiosClient.get<FreeQuotesResponse>(`/api/v2/quotes/free?${params}`);
    return data;
  },

  getFreeQuoteStatusCounts: async (search = "", tags: string[] = []): Promise<FreeQuoteStatusCounts> => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (tags.length > 0) params.set("tags", tags.join(","));
    const { data } = await axiosClient.get<FreeQuoteStatusCounts>(`/api/v2/quotes/free/status-counts?${params}`);
    return data;
  },

  getFreeQuoteBoardFacets: async (filters: BoardFacetParams): Promise<SocialBoardFacets> => {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.tags?.length) params.set("tags", filters.tags.join(","));
    if (filters.socialStatus) params.set("socialStatus", filters.socialStatus);
    if (filters.scheduledOnly) {
      params.set("scheduledOnly", "true");
      if (filters.scheduleFilter && filters.scheduleFilter !== "none") params.set("scheduleFilter", filters.scheduleFilter);
      if (filters.rangeStart) params.set("rangeStart", filters.rangeStart);
      if (filters.rangeEnd) params.set("rangeEnd", filters.rangeEnd);
    }
    if (filters.showOnPortal) params.set("showOnPortal", "true");
    setBoardFilters(params, filters);
    const { data } = await axiosClient.get<SocialBoardFacets>(`${QUOTE_ENDPOINTS.freeBoardFacets}?${params}`);
    return data;
  },

  setPortalVisibility: async (id: string, showOnPortal: boolean): Promise<void> => {
    await axiosClient.patch(`/api/v2/quotes/${id}/portal-visibility`, { show_on_portal: showOnPortal });
  },

  setFeatured: async (id: string, isFeatured: boolean): Promise<void> => {
    await axiosClient.patch(`/api/v2/quotes/${id}/featured`, { is_featured: isFeatured });
  },

  /** One social quote as the board's card row (404 outside the caller's scope). */
  getFreeQuoteById: async (id: string): Promise<EnrichedQuote> => {
    const { data } = await axiosClient.get<EnrichedQuote>(QUOTE_ENDPOINTS.freeById(id));
    return data;
  },

  getById: async (id: string): Promise<Quote> => {
    const { data } = await axiosClient.get<Quote>(`/api/v2/quotes/${id}`);
    return data;
  },

  create: async (quoteData: CreateQuoteData | FormData): Promise<Quote> => {
    const config = quoteData instanceof FormData ? { headers: { "Content-Type": "multipart/form-data" } } : {};
    const { data } = await axiosClient.post<Quote>("/api/v2/quotes", quoteData, config);
    return data;
  },

  createSocialPost: async (quoteData: Omit<CreateQuoteData, 'transaction_id'> | FormData): Promise<Quote> => {
    const config = quoteData instanceof FormData ? { headers: { "Content-Type": "multipart/form-data" } } : {};
    const { data } = await axiosClient.post<Quote>("/api/v2/quotes/social-post", quoteData, config);
    return data;
  },

  duplicate: async (quoteId: string, quoteData: Partial<CreateQuoteData> & Record<string, any>): Promise<Quote> => {
    const { data } = await axiosClient.post<Quote>(`/api/v2/quotes/${quoteId}/duplicate`, quoteData);
    return data;
  },

  update: async (id: string, quoteData: (Partial<CreateQuoteData> & Record<string, any>) | FormData): Promise<Quote> => {
    const config = quoteData instanceof FormData ? { headers: { "Content-Type": "multipart/form-data" } } : {};
    const { data } = await axiosClient.patch<Quote>(`/api/v2/quotes/${id}`, quoteData, config);
    return data;
  },

  delete: async (id: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${id}`);
  },

  addFlight: async (quoteId: string, flightData: any): Promise<any> => {
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/flights`, flightData);
    return data;
  },

  updateFlight: async (quoteId: string, flightId: string, flightData: any): Promise<any> => {
    const { data } = await axiosClient.patch(`/api/v2/quotes/${quoteId}/flights/${flightId}`, flightData);
    return data;
  },

  removeFlight: async (quoteId: string, flightId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${quoteId}/flights/${flightId}`);
  },

  addAccommodation: async (quoteId: string, accommodationData: any): Promise<any> => {
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/accommodations`, accommodationData);
    return data;
  },

  updateAccommodation: async (quoteId: string, accommodationId: string, accommodationData: any): Promise<any> => {
    const { data } = await axiosClient.patch(`/api/v2/quotes/${quoteId}/accommodations/${accommodationId}`, accommodationData);
    return data;
  },

  removeAccommodation: async (quoteId: string, accommodationId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${quoteId}/accommodations/${accommodationId}`);
  },

  addTransfer: async (quoteId: string, transferData: any): Promise<any> => {
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/transfers`, transferData);
    return data;
  },

  removeTransfer: async (quoteId: string, transferId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${quoteId}/transfers/${transferId}`);
  },

  addPassenger: async (quoteId: string, passengerData: any): Promise<any> => {
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/passengers`, passengerData);
    return data;
  },

  removePassenger: async (quoteId: string, passengerId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${quoteId}/passengers/${passengerId}`);
  },

  addImages: async (quoteId: string, imageUrls: string[]): Promise<any> => {
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/images`, { images: imageUrls });
    return data;
  },

  uploadImages: async (quoteId: string, files: File[]): Promise<any> => {
    const formData = new FormData();
    files.forEach(file => formData.append("images", file));
    const { data } = await axiosClient.post(`/api/v2/quotes/${quoteId}/images/upload`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  },

  removeImage: async (quoteId: string, imageId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/quotes/${quoteId}/images/${imageId}`);
  },

  setPrimaryImage: async (quoteId: string, imageId: string): Promise<any> => {
    const { data } = await axiosClient.patch(`/api/v2/quotes/${quoteId}/images/${imageId}/primary`);
    return data;
  },

  // `imageIds` is the full gallery in the desired order. Ids belonging to the
  // shared accommodation/lodge libraries are ignored server-side.
  // Identify images by id (saved rows) or by url (the edit form, which arranges
  // images before the new ones exist as rows).
  reorderImages: async (
    quoteId: string,
    order: { imageIds?: string[]; imageUrls?: string[] },
  ): Promise<any> => {
    const { data } = await axiosClient.patch(`/api/v2/quotes/${quoteId}/images/order`, order);
    return data;
  },

  setPrimary: async (quoteId: string): Promise<void> => {
    await axiosClient.patch(`/api/v2/quotes/${quoteId}/primary`);
  },

  // Tag management
  updateTags: async (quoteId: string, tags: string[]): Promise<Quote> => {
    const { data } = await axiosClient.put<Quote>(`/api/v2/quotes/${quoteId}/tags`, { tags });
    return data;
  },

  getTags: async (quoteId: string): Promise<string[]> => {
    const { data } = await axiosClient.get<string[]>(`/api/v2/quotes/${quoteId}/tags`);
    return data;
  },

  getRecentClientEngagement: async (
    limit = 10,
    scope: QuoteEngagementScope = {},
  ): Promise<QuoteEngagementRow[]> => {
    const { data } = await axiosClient.get<QuoteEngagementRow[]>(
      `/api/v2/quotes/engagement/recent`,
      { params: buildEngagementParams(limit, scope) },
    );
    return data;
  },
};

export interface QuoteEngagementView {
  quoteId: string;
  viewedAt: string;
  viewerName: string | null;
  deviceType: string | null;
  browser: string | null;
}

export interface QuoteEngagementRow {
  quoteId: string;
  quoteTitle: string;
  clientId: string | null;
  clientName: string;
  clientViewCount: number;
  lastViewedAt: string;
  /** The deal this quote belongs to has been converted to a booking. */
  booked: boolean;
  views: QuoteEngagementView[];
}
