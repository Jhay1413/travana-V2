import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TravelEntity,
  TravelHotelRow,
  TravelImportResult,
  TravelOverview,
  TravelPage,
  TravelPlacesResponse,
  TravelSearchHit,
  TravelTypeKind,
  TravelTypeRow,
} from "../types";
import type { TravelPatch } from "@shared/travel-data/travel-data.contract";
import { travelDataApi, type HotelListParams, type TravelWritePayloads } from "./travel-data.api";

export const travelDataKeys = {
  all: ["travel-data"] as const,
  overview: () => [...travelDataKeys.all, "overview"] as const,
  places: (countryId: string) => [...travelDataKeys.all, "places", countryId] as const,
  resortHotels: (resortId: string, page: number, search: string) => [...travelDataKeys.all, "resort-hotels", resortId, page, search] as const,
  hotels: (p: HotelListParams) => [...travelDataKeys.all, "hotels", p.filter, p.search.trim(), p.page] as const,
  search: (q: string) => [...travelDataKeys.all, "search", q] as const,
  types: (kind: TravelTypeKind) => [...travelDataKeys.all, "types", kind] as const,
};

export function useTravelOverview() {
  return useQuery<TravelOverview>({
    queryKey: travelDataKeys.overview(),
    queryFn: () => travelDataApi.overview(),
    retry: false,
  });
}

export function useTravelPlaces(countryId: string | null) {
  return useQuery<TravelPlacesResponse>({
    queryKey: travelDataKeys.places(countryId ?? ""),
    queryFn: () => travelDataApi.places(countryId ?? ""),
    enabled: !!countryId,
    retry: false,
  });
}

export function useResortHotels(resortId: string | null, page: number, search: string) {
  return useQuery<TravelPage<TravelHotelRow>>({
    queryKey: travelDataKeys.resortHotels(resortId ?? "", page, search),
    queryFn: () => travelDataApi.resortHotels(resortId ?? "", page, search),
    enabled: !!resortId,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useTravelHotels(params: HotelListParams, enabled: boolean) {
  return useQuery<TravelPage<TravelHotelRow>>({
    queryKey: travelDataKeys.hotels(params),
    queryFn: () => travelDataApi.hotels(params),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** Search hits for 2 or more letters. */
export function useTravelSearch(text: string) {
  const q = text.trim();
  return useQuery<TravelSearchHit[]>({
    queryKey: travelDataKeys.search(q),
    queryFn: () => travelDataApi.search(q),
    enabled: q.length >= 2,
    retry: false,
  });
}

export function useTravelTypes(kind: TravelTypeKind) {
  return useQuery<TravelTypeRow[]>({
    queryKey: travelDataKeys.types(kind),
    queryFn: () => travelDataApi.types(kind),
    retry: false,
  });
}

// The server validates each body against its entity's schema; the client only checks that it is one of the payloads.
interface CreateVars {
  entity: TravelEntity;
  body: TravelWritePayloads[TravelEntity];
}
interface UpdateVars {
  entity: TravelEntity;
  id: string;
  body: TravelPatch<TravelWritePayloads[TravelEntity]>;
}
interface DeleteVars {
  entity: TravelEntity;
  id: string;
}

/** After any edit the page's reads and the agents' pickers are stale. */
function useRefreshAfterWrite() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: travelDataKeys.all }), qc.invalidateQueries({ queryKey: ["lookup"] })]);
}

export function useCreateTravelRow() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (v: CreateVars) => travelDataApi.create(v.entity, v.body),
    onSuccess: () => refresh(),
  });
}

export function useUpdateTravelRow() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (v: UpdateVars) => travelDataApi.update(v.entity, v.id, v.body),
    onSuccess: () => refresh(),
  });
}

export function useDeleteTravelRow() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (v: DeleteVars) => travelDataApi.remove(v.entity, v.id),
    onSuccess: () => refresh(),
  });
}

export function useImportTravelCsv() {
  const refresh = useRefreshAfterWrite();
  return useMutation<TravelImportResult, Error, { csv: string; commit: boolean }>({
    mutationFn: (v) => travelDataApi.importCsv(v.csv, v.commit),
    onSuccess: (result) => (result.committed ? refresh().then(() => undefined) : undefined),
  });
}
