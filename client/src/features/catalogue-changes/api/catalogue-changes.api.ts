import axiosClient from "@/api/client/axios-client";
import { CATALOGUE_CHANGES_ENDPOINTS } from "@/api/endpoints";
import { CATALOGUE_PAGE_SIZE, type CatalogueChangeFilters, type CatalogueChangePage, type CatalogueStamp, type CatalogueTableOption } from "../types";

export function changesQuery(filters: CatalogueChangeFilters): string {
  const params = new URLSearchParams({ page: String(filters.page), pageSize: String(CATALOGUE_PAGE_SIZE) });
  if (filters.tableKey) params.set("tableKey", filters.tableKey);
  if (filters.action) params.set("action", filters.action);
  if (filters.orgId) params.set("orgId", filters.orgId);
  if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.set("dateTo", filters.dateTo);
  if (filters.search.trim()) params.set("search", filters.search.trim());
  return params.toString();
}

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const catalogueChangesApi = {
  list: async (filters: CatalogueChangeFilters): Promise<CatalogueChangePage> => {
    const { data } = await axiosClient.get<CatalogueChangePage>(`${CATALOGUE_CHANGES_ENDPOINTS.list}?${changesQuery(filters)}`);
    return data;
  },
  tables: async (): Promise<CatalogueTableOption[]> => {
    const { data } = await axiosClient.get<CatalogueTableOption[]>(CATALOGUE_CHANGES_ENDPOINTS.tables);
    return data ?? [];
  },
  stamps: async (tableKey: string, ids: string[]): Promise<Record<string, CatalogueStamp>> => {
    const params = new URLSearchParams({ tableKey, ids: ids.join(",") });
    const { data } = await axiosClient.get<Record<string, CatalogueStamp>>(`${CATALOGUE_CHANGES_ENDPOINTS.stamps}?${params}`);
    return data ?? {};
  },
};
