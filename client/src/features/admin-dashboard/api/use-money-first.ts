import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { organizationOverviewKeys } from "@/features/organization/api/use-organization-overview-queries";
import type { ActivityPeriod, HeadlineResponse, ProfitTrendResponse, TeamActivityResponse, TeamSalesResponse } from "../types";
import { adminDashboardApi } from "./admin-dashboard.api";

const key = (name: string, ...rest: Array<string | number | null>) => [...organizationOverviewKeys.all, name, ...rest] as const;

export const TREND_MONTHS = 6;

export function useHeadline(branchId?: string) {
  return useQuery<HeadlineResponse>({
    queryKey: key("headline", branchId ?? null),
    queryFn: () => adminDashboardApi.getHeadline(branchId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useTeamSales(branchId?: string, enabled = true) {
  return useQuery<TeamSalesResponse>({
    queryKey: key("team-sales", branchId ?? null),
    queryFn: () => adminDashboardApi.getTeamSales(branchId),
    placeholderData: keepPreviousData,
    enabled,
    retry: false,
  });
}

export function useProfitTrend(branchId?: string) {
  return useQuery<ProfitTrendResponse>({
    queryKey: key("profit-trend", TREND_MONTHS, branchId ?? null),
    queryFn: () => adminDashboardApi.getProfitTrend(TREND_MONTHS, branchId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useTeamActivity(period: ActivityPeriod, branchId?: string) {
  return useQuery<TeamActivityResponse>({
    queryKey: key("team-activity", period, branchId ?? null),
    queryFn: () => adminDashboardApi.getTeamActivity(period, branchId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
