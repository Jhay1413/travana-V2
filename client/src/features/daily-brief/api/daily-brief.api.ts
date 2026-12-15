import axiosClient from "@/api/client/axios-client";
import { DAILY_BRIEF_ENDPOINTS } from "@/api/endpoints";
import type { BriefDay, BriefScopeKey, BriefTickResult, DailyBrief } from "../types";

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const dailyBriefApi = {
  get: async (day: BriefDay, scope: BriefScopeKey): Promise<DailyBrief> => {
    const { data } = await axiosClient.get<DailyBrief>(DAILY_BRIEF_ENDPOINTS.brief, { params: { day, scope } });
    return data;
  },
  tick: async (pointKey: string, date: string, ticked: boolean): Promise<BriefTickResult> => {
    const { data } = await axiosClient.put<BriefTickResult>(DAILY_BRIEF_ENDPOINTS.meetingTick(pointKey), { date, ticked });
    return data;
  },
};
