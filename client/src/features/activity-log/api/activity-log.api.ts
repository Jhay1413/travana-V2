import axiosClient from "@/api/client/axios-client";
import { ACTIVITY_LOG_ENDPOINTS } from "@/api/endpoints";
import type { ActivityLogOptions, ActivityLogPage } from "@shared/activity-log/activity-log.contract";
import type { ActivityParams } from "../lib/activity-log-query";

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const activityLogApi = {
  list: async (params: ActivityParams): Promise<ActivityLogPage> => {
    const { data } = await axiosClient.get<ActivityLogPage>(ACTIVITY_LOG_ENDPOINTS.list, { params });
    return data;
  },
  options: async (orgId: string): Promise<ActivityLogOptions> => {
    const { data } = await axiosClient.get<ActivityLogOptions>(ACTIVITY_LOG_ENDPOINTS.options, { params: orgId ? { orgId } : {} });
    return data;
  },
};
