import type {
  AccommodationWritePayload,
  BoardBasisWritePayload,
  CountryWritePayload,
  DestinationWritePayload,
  PackageTypeWritePayload,
  ResortWritePayload,
  RoomTypeWritePayload,
  TravelPatch,
} from "@shared/travel-data/travel-data.contract";
import axiosClient from "@/api/client/axios-client";
import { TRAVEL_DATA_ENDPOINTS } from "@/api/endpoints";
import type {
  TravelEntity,
  TravelHotelFilter,
  TravelHotelRow,
  TravelImportResult,
  TravelOverview,
  TravelPage,
  TravelPlacesResponse,
  TravelSearchHit,
  TravelTypeKind,
  TravelTypeRow,
  TravelUsageDetail,
} from "../types";

export const HOTEL_PAGE_SIZE = 50;

/** The body each settings module takes on create; PATCH takes the same keys, all optional. */
export interface TravelWritePayloads {
  countries: CountryWritePayload;
  destinations: DestinationWritePayload;
  resorts: ResortWritePayload;
  accommodations: AccommodationWritePayload;
  "board-basis": BoardBasisWritePayload;
  "room-types": RoomTypeWritePayload;
  "package-types": PackageTypeWritePayload;
}

export interface HotelListParams {
  filter: TravelHotelFilter;
  search: string;
  page: number;
}

/** The query string of GET /hotels: blank search and the "all" filter are left out. */
export function hotelListQuery(p: HotelListParams): Record<string, string | number> {
  const search = p.search.trim();
  return {
    page: p.page,
    pageSize: HOTEL_PAGE_SIZE,
    ...(p.filter !== "all" ? { filter: p.filter } : {}),
    ...(search ? { search } : {}),
  };
}

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const travelDataApi = {
  overview: async (): Promise<TravelOverview> => {
    const { data } = await axiosClient.get<TravelOverview>(TRAVEL_DATA_ENDPOINTS.overview);
    return data;
  },
  places: async (countryId: string): Promise<TravelPlacesResponse> => {
    const { data } = await axiosClient.get<TravelPlacesResponse>(TRAVEL_DATA_ENDPOINTS.places, { params: { countryId } });
    return data;
  },
  resortHotels: async (resortId: string, page: number, search = ""): Promise<TravelPage<TravelHotelRow>> => {
    const text = search.trim();
    const { data } = await axiosClient.get<TravelPage<TravelHotelRow>>(TRAVEL_DATA_ENDPOINTS.resortHotels(resortId), {
      params: { page, pageSize: HOTEL_PAGE_SIZE, ...(text ? { search: text } : {}) },
    });
    return data;
  },
  hotels: async (params: HotelListParams): Promise<TravelPage<TravelHotelRow>> => {
    const { data } = await axiosClient.get<TravelPage<TravelHotelRow>>(TRAVEL_DATA_ENDPOINTS.hotels, { params: hotelListQuery(params) });
    return data;
  },
  search: async (q: string): Promise<TravelSearchHit[]> => {
    const { data } = await axiosClient.get<TravelSearchHit[]>(TRAVEL_DATA_ENDPOINTS.search, { params: { q } });
    return data;
  },
  types: async (kind: TravelTypeKind): Promise<TravelTypeRow[]> => {
    const { data } = await axiosClient.get<TravelTypeRow[]>(TRAVEL_DATA_ENDPOINTS.types(kind));
    return data;
  },
  usage: async (level: string, id: string): Promise<TravelUsageDetail> => {
    const { data } = await axiosClient.get<TravelUsageDetail>(TRAVEL_DATA_ENDPOINTS.usage(level, id));
    return data;
  },
  /** The whole catalogue as CSV (Super Admin). */
  exportCsv: async (): Promise<Blob> => {
    const { data } = await axiosClient.get<Blob>(TRAVEL_DATA_ENDPOINTS.exportCsv, { responseType: "blob" });
    return data;
  },
  /** commit false = preview only; true = write the rows that add something (Super Admin). */
  importCsv: async (csv: string, commit: boolean): Promise<TravelImportResult> => {
    const { data } = await axiosClient.post<TravelImportResult>(TRAVEL_DATA_ENDPOINTS.importCsv, { csv, commit });
    return data;
  },

  create: async <E extends TravelEntity>(entity: E, body: TravelWritePayloads[E]): Promise<{ id: string }> => {
    const { data } = await axiosClient.post<{ id: string }>(TRAVEL_DATA_ENDPOINTS.entity(entity), body);
    return data;
  },
  update: async <E extends TravelEntity>(entity: E, id: string, body: TravelPatch<TravelWritePayloads[E]>): Promise<void> => {
    await axiosClient.patch(TRAVEL_DATA_ENDPOINTS.entity(entity, id), body);
  },
  remove: async (entity: TravelEntity, id: string): Promise<void> => {
    await axiosClient.delete(TRAVEL_DATA_ENDPOINTS.entity(entity, id));
  },
};
