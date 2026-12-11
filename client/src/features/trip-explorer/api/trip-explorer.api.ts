import axiosClient from "@/api/client/axios-client";
import { TRIP_EXPLORER_ENDPOINTS } from "@/api/endpoints";
import { filenameFromContentDisposition } from "@/lib/export-filename";
import { TRIP_EXPORT_HEADERS } from "@shared/trip-explorer/trip-explorer.contract";
import type {
  TripBoardResponse,
  TripBulkReassignInput,
  TripBulkReassignResult,
  TripCalendarResponse,
  TripFilters,
  TripGroupKey,
  TripItemsResponse,
  TripOptionsResponse,
  TripSavedView,
  TripSortKey,
  TripSummaryResponse,
} from "@shared/trip-explorer/trip-explorer.contract";
import { exportCounts, type TripExportCounts } from "../lib/trip-export";
import { exportBody, exportQuery, filtersToParams, itemsQuery, summaryQuery, type TripListParams } from "../lib/trip-query";

export interface TripExportFile extends TripExportCounts {
  blob: Blob;
  filename: string;
}

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const tripExplorerApi = {
  items: async (filters: TripFilters, list: TripListParams): Promise<TripItemsResponse> => {
    const { data } = await axiosClient.get<TripItemsResponse>(`${TRIP_EXPLORER_ENDPOINTS.items}?${itemsQuery(filters, list)}`);
    return data;
  },
  summary: async (filters: TripFilters, groupBy: TripGroupKey): Promise<TripSummaryResponse> => {
    const { data } = await axiosClient.get<TripSummaryResponse>(`${TRIP_EXPLORER_ENDPOINTS.summary}?${summaryQuery(filters, groupBy)}`);
    return data;
  },
  board: async (filters: TripFilters): Promise<TripBoardResponse> => {
    const { data } = await axiosClient.get<TripBoardResponse>(`${TRIP_EXPLORER_ENDPOINTS.board}?${filtersToParams(filters)}`);
    return data;
  },
  calendar: async (filters: TripFilters): Promise<TripCalendarResponse> => {
    const { data } = await axiosClient.get<TripCalendarResponse>(`${TRIP_EXPLORER_ENDPOINTS.calendar}?${filtersToParams(filters)}`);
    return data;
  },
  options: async (): Promise<TripOptionsResponse> => {
    const { data } = await axiosClient.get<TripOptionsResponse>(TRIP_EXPLORER_ENDPOINTS.options);
    return data;
  },
  /**
   * The CSV with the server's file name and how many data rows it holds. `ids` limits it to the ticked rows: those go in a
   * POST body (a long selection never hits a URL limit); no selection uses the plain GET.
   */
  exportCsv: async (
    filters: TripFilters,
    sort: TripSortKey,
    dir: "asc" | "desc",
    columns: readonly string[],
    ids: readonly string[],
  ): Promise<TripExportFile> => {
    const response =
      ids.length > 0
        ? await axiosClient.post<Blob>(TRIP_EXPLORER_ENDPOINTS.export, exportBody(filters, sort, dir, columns, ids), { responseType: "blob" })
        : await axiosClient.get<Blob>(`${TRIP_EXPLORER_ENDPOINTS.export}?${exportQuery(filters, sort, dir, columns)}`, { responseType: "blob" });
    const header = response.headers["content-disposition"] as string | undefined;
    return {
      blob: response.data,
      filename: filenameFromContentDisposition(header, "trip-explorer.csv"),
      ...exportCounts(response.headers[TRIP_EXPORT_HEADERS.rows], response.headers[TRIP_EXPORT_HEADERS.truncated]),
    };
  },
  views: async (): Promise<TripSavedView[]> => {
    const { data } = await axiosClient.get<TripSavedView[]>(TRIP_EXPLORER_ENDPOINTS.views);
    return data;
  },
  saveView: async (input: { name: string; filters: TripFilters }): Promise<TripSavedView> => {
    const { data } = await axiosClient.post<TripSavedView>(TRIP_EXPLORER_ENDPOINTS.views, input);
    return data;
  },
  deleteView: async (id: string): Promise<void> => {
    await axiosClient.delete(TRIP_EXPLORER_ENDPOINTS.view(id));
  },
  reassign: async (input: TripBulkReassignInput): Promise<TripBulkReassignResult> => {
    const { data } = await axiosClient.post<TripBulkReassignResult>(TRIP_EXPLORER_ENDPOINTS.reassign, input);
    return data;
  },
};
