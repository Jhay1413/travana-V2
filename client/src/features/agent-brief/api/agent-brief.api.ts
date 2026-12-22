import axiosClient from "@/api/client/axios-client";
import { AGENT_BRIEF_ENDPOINTS } from "@/api/endpoints";
import type { AgentBrief, AgentBriefNote, BriefDay } from "../types";

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const agentBriefApi = {
  get: async (userId: string, day: BriefDay): Promise<AgentBrief> => {
    const { data } = await axiosClient.get<AgentBrief>(AGENT_BRIEF_ENDPOINTS.brief(userId), { params: { day } });
    return data;
  },
  saveNote: async (userId: string, body: string): Promise<AgentBriefNote> => {
    const { data } = await axiosClient.put<AgentBriefNote>(AGENT_BRIEF_ENDPOINTS.notes(userId), { body });
    return data;
  },
};
