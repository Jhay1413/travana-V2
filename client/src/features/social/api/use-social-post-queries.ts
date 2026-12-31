import { useCallback } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  socialPostApi,
  type GeneralPostCountsParams,
  type GeneralPostListParams,
  type GeneralPostPage,
  type GeneralPostStatusCounts,
  type QuoteImageSource,
  type TravelDeal,
  type UploadedMedia,
} from "./social-post.api";

export const socialPostKeys = {
  all: ["socialPosts"] as const,
  byQuote: (quoteId: string) => [...socialPostKeys.all, "quote", quoteId] as const,
  media: (id: string) => [...socialPostKeys.all, "media", id] as const,
  quoteImages: (quoteId: string) => [...socialPostKeys.all, "quote-images", quoteId] as const,
  /** Every general-post list and count; invalidated together after any change to a general post. */
  general: () => [...socialPostKeys.all, "general"] as const,
};

export type GeneralPostsFilter = Omit<GeneralPostListParams, "page">;

/** General posts (no quote), page by page, newest first. Disabled for filters that can never match one. */
export function useGeneralPostsInfinite(filter: GeneralPostsFilter, enabled = true) {
  return useInfiniteQuery<GeneralPostPage>({
    queryKey: [...socialPostKeys.general(), "list", filter],
    queryFn: ({ pageParam }) => socialPostApi.listGeneral({ ...filter, page: pageParam as number }),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    initialPageParam: 0 as number,
    enabled,
  });
}

/** Status counts of general posts (honours search and the range, not the status). */
export function useGeneralPostStatusCounts(params: GeneralPostCountsParams, enabled = true) {
  return useQuery<GeneralPostStatusCounts>({
    queryKey: [...socialPostKeys.general(), "counts", params],
    queryFn: () => socialPostApi.generalStatusCounts(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTravelDeal(quoteId: string, enabled = true) {
  return useQuery<TravelDeal | null>({
    queryKey: socialPostKeys.byQuote(quoteId),
    queryFn: () => socialPostApi.getByQuoteId(quoteId),
    enabled: !!quoteId && enabled,
  });
}

export function usePostMedia(dealId: string | null | undefined, enabled = true) {
  return useQuery<{ media: UploadedMedia[]; postContent: string }>({
    queryKey: socialPostKeys.media(dealId ?? ""),
    queryFn: () => socialPostApi.getMedia(dealId!),
    enabled: !!dealId && enabled,
  });
}

/** Imperative, always-fresh load of a quote's post, written through the query cache. */
export function useFetchTravelDeal() {
  const queryClient = useQueryClient();
  return useCallback(
    (quoteId: string): Promise<TravelDeal | null> =>
      queryClient.fetchQuery({
        queryKey: socialPostKeys.byQuote(quoteId),
        queryFn: () => socialPostApi.getByQuoteId(quoteId),
        staleTime: 0,
      }),
    [queryClient],
  );
}

/** Imperative, always-fresh load of a post's media. */
export function useFetchPostMedia() {
  const queryClient = useQueryClient();
  return useCallback(
    (dealId: string): Promise<{ media: UploadedMedia[]; postContent: string }> =>
      queryClient.fetchQuery({
        queryKey: socialPostKeys.media(dealId),
        queryFn: () => socialPostApi.getMedia(dealId),
        staleTime: 0,
      }),
    [queryClient],
  );
}

/** Imperative, always-fresh load of a quote's image sources. */
export function useFetchQuoteImages() {
  const queryClient = useQueryClient();
  return useCallback(
    (quoteId: string): Promise<QuoteImageSource[]> =>
      queryClient.fetchQuery({
        queryKey: socialPostKeys.quoteImages(quoteId),
        queryFn: () => socialPostApi.getQuoteImages(quoteId),
        staleTime: 0,
      }),
    [queryClient],
  );
}
