import axiosClient from "@/api/client/axios-client";
import { FORWARDS_ENDPOINTS } from "@/api/endpoints";
import { filenameFromContentDisposition } from "@/lib/export-filename";
import type { ForwardMonthBookingsResponse, ForwardUpcomingResponse, ForwardsOverview } from "../types";

export const UPCOMING_DAYS = 14;

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const forwardsApi = {
  getOverview: async (): Promise<ForwardsOverview> => {
    const { data } = await axiosClient.get<ForwardsOverview>(FORWARDS_ENDPOINTS.overview);
    return data;
  },
  getUpcoming: async (days: number): Promise<ForwardUpcomingResponse> => {
    const { data } = await axiosClient.get<ForwardUpcomingResponse>(FORWARDS_ENDPOINTS.upcoming, { params: { days } });
    return data;
  },
  getMonthBookings: async (month: string): Promise<ForwardMonthBookingsResponse> => {
    const { data } = await axiosClient.get<ForwardMonthBookingsResponse>(FORWARDS_ENDPOINTS.monthBookings(month));
    return data;
  },
  /** The forwards CSV with the server's file name. */
  exportCsv: async (): Promise<{ blob: Blob; filename: string }> => {
    const response = await axiosClient.get<Blob>(FORWARDS_ENDPOINTS.export, { responseType: "blob" });
    const header = response.headers["content-disposition"] as string | undefined;
    return { blob: response.data, filename: filenameFromContentDisposition(header, "forwards.csv") };
  },
};
