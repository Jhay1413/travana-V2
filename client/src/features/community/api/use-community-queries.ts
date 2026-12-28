import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { socialPostKeys } from "@/features/social";
import { communityApi } from "./community.api";
import type {
  AddToSocialResult,
  AdminCommunityListParams,
  AdminStatusResult,
  AdminCommunityPostPage,
  CommunityImportResult,
  CommunityListParams,
  CommunityPostDetails,
  CommunityPostPage,
  CommunitySettableStatus,
} from "../types";

export const communityKeys = {
  all: ["communityPosts"] as const,
  list: (filter: Omit<CommunityListParams, "page">) => [...communityKeys.all, "list", filter] as const,
  details: (id: string) => [...communityKeys.all, "details", id] as const,
  admin: (params: AdminCommunityListParams) => [...communityKeys.all, "admin", params] as const,
};

export type CommunityFilter = Omit<CommunityListParams, "page">;

/** Community posts page by page (newest first, as served). */
export function useCommunityPostsInfinite(filter: CommunityFilter) {
  return useInfiniteQuery<CommunityPostPage>({
    queryKey: communityKeys.list(filter),
    queryFn: ({ pageParam }) => communityApi.list({ ...filter, page: pageParam as number }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    initialPageParam: 1 as number,
    // "Added" depends on posts made or deleted on Social Posts, so re-read whenever the board is opened.
    refetchOnMount: "always",
    // Changing a filter keeps the old cards on screen until the new ones arrive (no flash of the spinner).
    placeholderData: keepPreviousData,
  });
}

/** One post's details for the popup (names, flights, cruise / lodge). Only fetched while the popup is open. */
export function useCommunityPostDetails(id: string | null) {
  return useQuery<CommunityPostDetails>({
    queryKey: communityKeys.details(id ?? ""),
    queryFn: () => communityApi.details(id as string),
    enabled: id !== null,
    staleTime: 60_000,
  });
}

/** Adds a Community post to the caller's Social Posts (the server makes the General post and its text). */
export function useAddToSocial() {
  const queryClient = useQueryClient();
  return useMutation<AddToSocialResult, unknown, string>({
    mutationFn: (id) => communityApi.addToSocial(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
      // The new post must show on the Social Posts board the user is taken to next.
      void queryClient.invalidateQueries({ queryKey: socialPostKeys.general() });
    },
  });
}

/** Super Admin: every post with its status, one page at a time. */
export function useAdminCommunityPosts(params: AdminCommunityListParams) {
  return useQuery<AdminCommunityPostPage>({
    queryKey: communityKeys.admin(params),
    queryFn: () => communityApi.adminList(params),
    placeholderData: keepPreviousData,
  });
}

interface SetStatusInput {
  id: string;
  status: CommunitySettableStatus;
}

/** Super Admin: hide or unhide a post. */
export function useSetCommunityStatus() {
  const queryClient = useQueryClient();
  return useMutation<AdminStatusResult, unknown, SetStatusInput>({
    mutationFn: ({ id, status }) => communityApi.adminSetStatus(id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
    },
  });
}

/** Super Admin: import deals from JSON file(s); the list refreshes so new posts show. */
export function useImportCommunityPosts() {
  const queryClient = useQueryClient();
  return useMutation<CommunityImportResult, unknown, unknown[]>({
    mutationFn: (deals) => communityApi.adminImport(deals),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
    },
  });
}
