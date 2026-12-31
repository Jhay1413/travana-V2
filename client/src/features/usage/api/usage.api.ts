import axiosClient from "@/api/client/axios-client";
import { USAGE_ENDPOINTS } from "@/api/endpoints";
import type { PlanFitView, UsageAlertSettings, UsageAlertSettingsView, UsageHistoryView, UsageMonthView } from "../types";

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const usageApi = {
  /** `month` is YYYY-MM; leave it out for the current month. */
  month: async (month?: string): Promise<UsageMonthView> => {
    const { data } = await axiosClient.get<UsageMonthView>(USAGE_ENDPOINTS.month, { params: month ? { month } : {} });
    return data;
  },
  months: async (months: number): Promise<UsageHistoryView> => {
    const { data } = await axiosClient.get<UsageHistoryView>(USAGE_ENDPOINTS.months, { params: { months } });
    return data;
  },
  planFit: async (): Promise<PlanFitView> => {
    const { data } = await axiosClient.get<PlanFitView>(USAGE_ENDPOINTS.planFit);
    return data;
  },
  alertSettings: async (): Promise<UsageAlertSettingsView> => {
    const { data } = await axiosClient.get<UsageAlertSettingsView>(USAGE_ENDPOINTS.alertSettings);
    return data;
  },
  saveAlertSettings: async (settings: UsageAlertSettings): Promise<UsageAlertSettings> => {
    const { data } = await axiosClient.put<UsageAlertSettings>(USAGE_ENDPOINTS.alertSettings, settings);
    return data;
  },
};
