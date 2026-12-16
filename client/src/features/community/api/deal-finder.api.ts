import axiosClient from "@/api/client/axios-client";
import { DEAL_FINDER_ENDPOINTS } from "@/api/endpoints";
import { importCapturedPage, type ImportSupplier, type PageCaptureImportInput, type PageCaptureImportResult } from "@/features/quote";
import { mapToIdsAt, type JsonMappingInput, type JsonMappingResult } from "@/features/json-mapper";
import type { Airport } from "@/features/airport";
import type { TourOperator } from "@/features/tour-operator";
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

/** The longest search the board sends (the search box stops there too). */
export const MAX_SEARCH_LENGTH = 100;

/** Query params with the empty ones left out ("all" is the server default for `owner`). */
export function buildDealFinderListQuery(params: DealFinderListParams): Record<string, string | number> {
  const query: Record<string, string | number> = { page: params.page, pageSize: params.pageSize };
  if (params.search?.trim()) query.search = params.search.trim().slice(0, MAX_SEARCH_LENGTH);
  if (params.destination?.trim()) query.destination = params.destination.trim();
  if (params.owner && params.owner !== "all") query.owner = params.owner;
  return query;
}

/** The deal finder's catalogue has no agency link, so the agency-only fields come back null. */
interface DealFinderOperatorRow {
  id: string;
  linkId: string | null;
  name: string | null;
  logo_url: string | null;
  code: string | null;
  commission_percentage: string | null;
  balance_due_weeks: number | null;
  is_active: boolean;
}

export function toTourOperator(row: DealFinderOperatorRow): TourOperator {
  return { ...row, linkId: row.linkId ?? "", balance_due_weeks: row.balance_due_weeks ?? 0 };
}

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const dealFinderApi = {
  list: async (params: DealFinderListParams): Promise<DealFinderPostPage> => {
    const { data } = await axiosClient.get<DealFinderPostPage>(DEAL_FINDER_ENDPOINTS.posts, { params: buildDealFinderListQuery(params) });
    return data;
  },

  get: async (id: string): Promise<DealFinderPost> => {
    const { data } = await axiosClient.get<DealFinderPost>(DEAL_FINDER_ENDPOINTS.post(id));
    return data;
  },

  create: async (body: DealFinderPostBody): Promise<DealFinderPost> => {
    const { data } = await axiosClient.post<DealFinderPost>(DEAL_FINDER_ENDPOINTS.posts, body);
    return data;
  },

  update: async (id: string, body: DealFinderPostBody): Promise<DealFinderUpdateResult> => {
    const { data } = await axiosClient.put<DealFinderUpdateResult>(DEAL_FINDER_ENDPOINTS.post(id), body);
    return data;
  },

  remove: async (id: string): Promise<DealFinderRemoveResult> => {
    const { data } = await axiosClient.delete<DealFinderRemoveResult>(DEAL_FINDER_ENDPOINTS.post(id));
    return data;
  },

  // The form's lookups and import calls, served without an agency.
  airports: async (): Promise<Airport[]> => {
    const { data } = await axiosClient.get<Airport[]>(DEAL_FINDER_ENDPOINTS.airports);
    return data;
  },

  tourOperators: async (): Promise<TourOperator[]> => {
    const { data } = await axiosClient.get<DealFinderOperatorRow[]>(DEAL_FINDER_ENDPOINTS.tourOperators);
    return data.map(toTourOperator);
  },

  supplierScrapers: async (): Promise<ImportSupplier[]> => {
    const { data } = await axiosClient.get<ImportSupplier[]>(DEAL_FINDER_ENDPOINTS.supplierScrapers);
    return data;
  },

  importPage: (input: PageCaptureImportInput): Promise<PageCaptureImportResult> => importCapturedPage(DEAL_FINDER_ENDPOINTS.importPage, input),

  mapToIds: (input: JsonMappingInput): Promise<JsonMappingResult> => mapToIdsAt(DEAL_FINDER_ENDPOINTS.mapToIds, input),

  // Super Admin: the accounts themselves.
  adminList: async (): Promise<DealFinderAccount[]> => {
    const { data } = await axiosClient.get<DealFinderAccount[]>(DEAL_FINDER_ENDPOINTS.adminList);
    return data;
  },

  adminCreate: async (input: CreateDealFinderInput): Promise<DealFinderAccountResult> => {
    const { data } = await axiosClient.post<DealFinderAccountResult>(DEAL_FINDER_ENDPOINTS.adminList, input);
    return data;
  },

  adminDeactivate: async (id: string): Promise<{ id: string; banned: true }> => {
    const { data } = await axiosClient.patch<{ id: string; banned: true }>(DEAL_FINDER_ENDPOINTS.adminDeactivate(id), {});
    return data;
  },

  adminReactivate: async (id: string): Promise<{ id: string; banned: false }> => {
    const { data } = await axiosClient.patch<{ id: string; banned: false }>(DEAL_FINDER_ENDPOINTS.adminReactivate(id), {});
    return data;
  },

  adminResetPassword: async (id: string, password: string): Promise<{ id: string }> => {
    const { data } = await axiosClient.post<{ id: string }>(DEAL_FINDER_ENDPOINTS.adminPassword(id), { password });
    return data;
  },
};
