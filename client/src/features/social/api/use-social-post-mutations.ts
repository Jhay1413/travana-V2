import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { socialPostApi, type CreateGeneralPostInput, type GeneratePostParams, type SchedulePostResult, type TravelDeal, type UpdatePostInput } from "./social-post.api";
import { socialPostKeys } from "./use-social-post-queries";
import { invalidateQuoteImageRelated, quoteKeys } from "@/features/quote";

/** Auto-upscaling swaps quote images for sharper copies, so cached quotes are stale. */
function invalidateQuotesIfUpscaled(queryClient: QueryClient, deal: SchedulePostResult): void {
  if (deal.autoUpscale && deal.autoUpscale.upscaled.length > 0) {
    queryClient.invalidateQueries({ queryKey: quoteKeys.all });
  }
}

/** A quote's post is cached under its quote; a general post has no quote, so only the board lists refresh. */
function syncDealCaches(queryClient: QueryClient, deal: TravelDeal): void {
  if (deal.quote_id) queryClient.setQueryData(socialPostKeys.byQuote(deal.quote_id), deal);
  queryClient.invalidateQueries({ queryKey: quoteKeys.freeQuotes() });
  queryClient.invalidateQueries({ queryKey: socialPostKeys.general() });
}

export function useGeneratePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: GeneratePostParams) => socialPostApi.generate(data),
    onSuccess: (deal) => syncDealCaches(queryClient, deal),
  });
}

/** Creates the row of a new general post (first Save draft / Schedule). */
export function useCreateGeneralPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateGeneralPostInput) => socialPostApi.createGeneral(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: socialPostKeys.general() }),
  });
}

/** Deletes a general post that is not on OnlySocials. */
export function useDeleteGeneralPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => socialPostApi.deleteGeneral(id),
    // Also on failure (e.g. 409 because the post is scheduled): the list is re-read so the card shows its real state.
    onSettled: async () => {
      // A deleted copy of a Community post must flip its card back to "Not added". Literal key: the community
      // feature imports social, so importing its key here would be circular.
      void queryClient.invalidateQueries({ queryKey: ["communityPosts"] });
      await queryClient.invalidateQueries({ queryKey: socialPostKeys.general() });
    },
  });
}

export function useSavePost() {
  const queryClient = useQueryClient();
  return useMutation({
    // `isGeneral`: the post has no quote, so there is no quote cover to refresh.
    mutationFn: ({ id, data }: { id: string; data: UpdatePostInput; isGeneral?: boolean }) =>
      socialPostApi.update(id, data),
    onSuccess: (deal) => syncDealCaches(queryClient, deal),
    // A save that carries the photo list can swap the quote's cover (the post's first photo), which the board
    // cards, the quote page, deals, bookings and the client page read. It runs on failure too: the server can swap
    // the cover and then refuse the accounts part with a 400.
    onSettled: (_deal, _error, { data, isGeneral }) => {
      if (data.postImages && !isGeneral) invalidateQuoteImageRelated(queryClient);
    },
  });
}

export function useScheduleOnOnlySocials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, formData }: { id: string; formData: FormData }) =>
      socialPostApi.scheduleOnOnlySocials(id, formData),
    onSuccess: (deal) => syncDealCaches(queryClient, deal),
  });
}

export function useRescheduleOnOnlySocials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, formData }: { id: string; formData: FormData }) =>
      socialPostApi.rescheduleOnOnlySocials(id, formData),
    onSuccess: (deal) => {
      syncDealCaches(queryClient, deal);
      queryClient.invalidateQueries({ queryKey: socialPostKeys.media(deal.id) });
    },
  });
}

export function useUnschedulePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => socialPostApi.unschedule(id),
    onSuccess: (deal) => syncDealCaches(queryClient, deal),
  });
}

export function useUploadMedia() {
  return useMutation({
    mutationFn: (files: File[]) => socialPostApi.uploadMedia(files),
  });
}
