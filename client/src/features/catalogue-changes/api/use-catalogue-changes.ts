import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { CatalogueChangeFilters } from "../types";
import { catalogueChangesApi } from "./catalogue-changes.api";

export const catalogueChangeKeys = {
  all: ["catalogue-changes"] as const,
  list: (filters: CatalogueChangeFilters) => [...catalogueChangeKeys.all, "list", filters] as const,
  tables: () => [...catalogueChangeKeys.all, "tables"] as const,
  stamps: (tableKey: string, ids: string[]) => [...catalogueChangeKeys.all, "stamps", tableKey, ids] as const,
};

export function useCatalogueChanges(filters: CatalogueChangeFilters) {
  return useQuery({
    queryKey: catalogueChangeKeys.list(filters),
    queryFn: () => catalogueChangesApi.list(filters),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export function useCatalogueTables() {
  return useQuery({ queryKey: catalogueChangeKeys.tables(), queryFn: catalogueChangesApi.tables, staleTime: 10 * 60_000 });
}

/** Added / last-edited details for the rows on one Data Management page. */
export function useCatalogueStamps(tableKey: string, ids: string[]) {
  return useQuery({
    queryKey: catalogueChangeKeys.stamps(tableKey, ids),
    queryFn: () => catalogueChangesApi.stamps(tableKey, ids),
    enabled: ids.length > 0,
    staleTime: 15_000,
  });
}
