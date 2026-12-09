import axiosClient from "@/api/client/axios-client";
import { ORGANIZATION_OVERVIEW_ENDPOINTS } from "@/api/endpoints";
import { filenameFromContentDisposition } from "@/lib/export-filename";
import type {
  ActivityPeriod,
  HeadlineResponse,
  ProfitTrendResponse,
  TeamActivityResponse,
  TeamSalesResponse,
} from "../types";

const branchParam = (branchId?: string) => (branchId ? { branchId } : {});

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const adminDashboardApi = {
  getHeadline: async (branchId?: string): Promise<HeadlineResponse> => {
    const { data } = await axiosClient.get<HeadlineResponse>(ORGANIZATION_OVERVIEW_ENDPOINTS.headline, { params: branchParam(branchId) });
    return data;
  },
  getTeamSales: async (branchId?: string): Promise<TeamSalesResponse> => {
    const { data } = await axiosClient.get<TeamSalesResponse>(ORGANIZATION_OVERVIEW_ENDPOINTS.teamSales, { params: branchParam(branchId) });
    return data;
  },
  getProfitTrend: async (months: number, branchId?: string): Promise<ProfitTrendResponse> => {
    const { data } = await axiosClient.get<ProfitTrendResponse>(ORGANIZATION_OVERVIEW_ENDPOINTS.profitTrend, {
      params: { months, ...branchParam(branchId) },
    });
    return data;
  },
  getTeamActivity: async (period: ActivityPeriod, branchId?: string): Promise<TeamActivityResponse> => {
    const { data } = await axiosClient.get<TeamActivityResponse>(ORGANIZATION_OVERVIEW_ENDPOINTS.teamActivity, {
      params: { period, ...branchParam(branchId) },
    });
    return data;
  },
  /** The team-sales CSV for the current branch selection, with the server's file name. */
  exportTeamSales: async (branchId?: string): Promise<{ blob: Blob; filename: string }> => {
    const response = await axiosClient.get<Blob>(ORGANIZATION_OVERVIEW_ENDPOINTS.teamSalesExport, {
      params: branchParam(branchId),
      responseType: "blob",
    });
    const header = response.headers["content-disposition"] as string | undefined;
    return { blob: response.data, filename: filenameFromContentDisposition(header, "team-sales.csv") };
  },
};
