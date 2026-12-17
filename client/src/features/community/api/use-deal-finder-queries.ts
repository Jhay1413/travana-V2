import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEAL_FINDER_ENDPOINTS } from "@/api/endpoints";
import { airportKeys, type Airport } from "@/features/airport";
import { supplierScraperKeys } from "@/features/supplier-scraper";
import { tourOperatorKeys, type TourOperator } from "@/features/tour-operator";
import type { QuoteFormSources, ImportSupplier } from "@/features/quote";
import { dealFinderApi } from "./deal-finder.api";
import { communityKeys } from "./use-community-queries";
import type {
  CreateDealFinderInput,
  DealFinderAccount,
  DealFinderAccountResult,
  DealFinderListParams,
  DealFinderPost,
  DealFinderPostBody,
  DealFinderPostPage,
  DealFinderRemoveResult,
  DealFinderUpdateResult,
} from "../types";

export const dealFinderKeys = {
  // Under communityKeys.all so every community invalidation also refreshes the deal finder board.
  list: (filter: Omit<DealFinderListParams, "page">) => [...communityKeys.all, "dealFinder", "list", filter] as const,
  post: (id: string) => [...communityKeys.all, "dealFinder", "post", id] as const,
  accounts: ["dealFinderAccounts"] as const,
};

export type DealFinderFilter = Omit<DealFinderListParams, "page">;

/** The deal finder board page by page (newest first, as served). */
export function useDealFinderPostsInfinite(filter: DealFinderFilter) {
  return useInfiniteQuery<DealFinderPostPage>({
    queryKey: dealFinderKeys.list(filter),
    queryFn: ({ pageParam }) => dealFinderApi.list({ ...filter, page: pageParam as number }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    initialPageParam: 1 as number,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
  });
}

/** One of the finder's own posts, with its saved form (for Edit). Always read fresh. */
export function useDealFinderPost(id: string | null) {
  return useQuery<DealFinderPost>({
    queryKey: dealFinderKeys.post(id ?? ""),
    queryFn: () => dealFinderApi.get(id ?? ""),
    enabled: !!id,
    gcTime: 0,
  });
}

export function useCreateDealFinderPost() {
  const queryClient = useQueryClient();
  return useMutation<DealFinderPost, unknown, DealFinderPostBody>({
    mutationFn: (body) => dealFinderApi.create(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
    },
  });
}

export function useUpdateDealFinderPost() {
  const queryClient = useQueryClient();
  return useMutation<DealFinderUpdateResult, unknown, { id: string; body: DealFinderPostBody }>({
    mutationFn: ({ id, body }) => dealFinderApi.update(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
    },
  });
}

export function useRemoveDealFinderPost() {
  const queryClient = useQueryClient();
  return useMutation<DealFinderRemoveResult, unknown, string>({
    mutationFn: (id) => dealFinderApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: communityKeys.all });
    },
  });
}

// ── The quote form's lookups for a user with no agency ───────────────────────────────────────────────
// Keys sit under the staff keys' prefixes so the importer's "refresh the catalogue" invalidations reach them too.

function useDealFinderTourOperators() {
  return useQuery<TourOperator[]>({ queryKey: [...tourOperatorKeys.all, "deal-finder"], queryFn: dealFinderApi.tourOperators });
}

function useDealFinderAirports() {
  return useQuery<Airport[]>({ queryKey: [...airportKeys.all, "deal-finder"], queryFn: dealFinderApi.airports });
}

const NO_AIRPORT_IDS: string[] = [];

/** A deal finder has no usage history to pin airports by. */
function useNoMostUsedAirports(): { data: string[] } {
  return { data: NO_AIRPORT_IDS };
}

function useDealFinderSupplierScrapers() {
  return useQuery<ImportSupplier[]>({ queryKey: [...supplierScraperKeys.all, "deal-finder"], queryFn: dealFinderApi.supplierScrapers });
}

/** The quote form's sources for the deal finder: the /deal-finder endpoints, the same shapes as the staff ones. */
export const DEAL_FINDER_FORM_SOURCES: QuoteFormSources = {
  useTourOperators: useDealFinderTourOperators,
  useAirports: useDealFinderAirports,
  useMostUsedDepartureAirportIds: useNoMostUsedAirports,
  useSupplierScrapers: useDealFinderSupplierScrapers,
  importPage: dealFinderApi.importPage,
  mapToIds: dealFinderApi.mapToIds,
  presignUrl: DEAL_FINDER_ENDPOINTS.presign,
};

// ── Super Admin: the accounts ────────────────────────────────────────────────────────────────────────

export function useDealFinderAccounts() {
  return useQuery<DealFinderAccount[]>({ queryKey: dealFinderKeys.accounts, queryFn: dealFinderApi.adminList });
}

function useAccountMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation<TResult, unknown, TInput>({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: dealFinderKeys.accounts });
    },
  });
}

export function useCreateDealFinderAccount() {
  return useAccountMutation<CreateDealFinderInput, DealFinderAccountResult>((input) => dealFinderApi.adminCreate(input));
}

export function useDeactivateDealFinder() {
  return useAccountMutation<string, { id: string; banned: true }>((id) => dealFinderApi.adminDeactivate(id));
}

export function useReactivateDealFinder() {
  return useAccountMutation<string, { id: string; banned: false }>((id) => dealFinderApi.adminReactivate(id));
}

export function useResetDealFinderPassword() {
  return useAccountMutation<{ id: string; password: string }, { id: string }>(({ id, password }) => dealFinderApi.adminResetPassword(id, password));
}
