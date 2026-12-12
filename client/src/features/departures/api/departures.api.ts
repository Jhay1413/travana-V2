import axiosClient from "@/api/client/axios-client";
import { DEPARTURES_ENDPOINTS } from "@/api/endpoints";
import { balancesQueryParams, ticketsQueryParams } from "../lib/list-params";
import type {
  BalancesPageParams,
  DepartureCheckKey,
  DepartureFacets,
  DeparturePage,
  DepartureListParams,
  DepartureRow,
  DepartureSummary,
  TicketsPageParams,
} from "../types";

// The axios response interceptor already unwraps the `{ success, data }` envelope,
// so `response.data` IS the payload here.
export const departuresApi = {
  list: async (params: DepartureListParams): Promise<DepartureRow[]> => {
    const { data } = await axiosClient.get<{ rows: DepartureRow[] }>(DEPARTURES_ENDPOINTS.list, {
      params: {
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
        ...(params.branchId ? { branchId: params.branchId } : {}),
        ...(params.limit ? { limit: params.limit } : {}),
      },
    });
    return data.rows;
  },
  ticketsPage: async (params: TicketsPageParams): Promise<DeparturePage> => {
    const { data } = await axiosClient.get<DeparturePage>(DEPARTURES_ENDPOINTS.tickets, { params: ticketsQueryParams(params) });
    return data;
  },
  balancesPage: async (params: BalancesPageParams): Promise<DeparturePage> => {
    const { data } = await axiosClient.get<DeparturePage>(DEPARTURES_ENDPOINTS.balances, { params: balancesQueryParams(params) });
    return data;
  },
  facets: async (branchId?: string): Promise<DepartureFacets> => {
    const { data } = await axiosClient.get<DepartureFacets>(DEPARTURES_ENDPOINTS.facets, {
      params: branchId ? { branchId } : {},
    });
    return data;
  },
  summary: async (days: number, branchId?: string): Promise<DepartureSummary> => {
    const { data } = await axiosClient.get<DepartureSummary>(DEPARTURES_ENDPOINTS.summary, {
      params: { days, ...(branchId ? { branchId } : {}) },
    });
    return data;
  },
  setCheck: async (bookingId: string, key: DepartureCheckKey, value: boolean): Promise<DepartureRow> => {
    const { data } = await axiosClient.patch<DepartureRow>(DEPARTURES_ENDPOINTS.checks(bookingId), { key, value });
    return data;
  },
};
