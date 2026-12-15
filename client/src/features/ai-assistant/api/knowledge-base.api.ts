import axiosClient from "@/api/client/axios-client";
import { PLATFORM_ORG_AI_ENDPOINTS } from "@/api/endpoints";
import type { KbEntry, KbEntryCreatePayload, KbEntryUpdatePayload } from "../types";

// Super Admin side: the knowledge base of one agency, addressed by the agency id.
export const knowledgeBaseApi = {
  getAll: async (orgId: string): Promise<KbEntry[]> => {
    const { data } = await axiosClient.get<KbEntry[]>(PLATFORM_ORG_AI_ENDPOINTS.knowledge(orgId));
    return data;
  },

  create: async (orgId: string, payload: KbEntryCreatePayload): Promise<KbEntry> => {
    const { data } = await axiosClient.post<KbEntry>(PLATFORM_ORG_AI_ENDPOINTS.knowledge(orgId), payload);
    return data;
  },

  update: async (orgId: string, id: string, payload: KbEntryUpdatePayload): Promise<KbEntry> => {
    const { data } = await axiosClient.put<KbEntry>(PLATFORM_ORG_AI_ENDPOINTS.knowledgeEntry(orgId, id), payload);
    return data;
  },

  delete: async (orgId: string, id: string): Promise<{ ok: true }> => {
    const { data } = await axiosClient.delete<{ ok: true }>(PLATFORM_ORG_AI_ENDPOINTS.knowledgeEntry(orgId, id));
    return data;
  },
};
