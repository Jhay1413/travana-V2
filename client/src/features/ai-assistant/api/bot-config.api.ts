import axiosClient from "@/api/client/axios-client";
import { BOT_CONFIG_ENDPOINTS, PLATFORM_ORG_AI_ENDPOINTS } from "@/api/endpoints";
import type { BotConfigResponse, BotConfigUpdatePayload, BotMode } from "../types";

// Agency side: only what the Integrations "Real-time messages" card needs (live connection state + the webhook
// switch). The persona, rules and auto-reply switch are managed by the Super Admin (see orgBotConfigApi).
export const botConfigApi = {
  get: async (): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.get<BotConfigResponse>(BOT_CONFIG_ENDPOINTS.status);
    return data;
  },

  connectWebhook: async (): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.post<BotConfigResponse>(BOT_CONFIG_ENDPOINTS.webhook);
    return data;
  },

  disconnectWebhook: async (): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.delete<BotConfigResponse>(BOT_CONFIG_ENDPOINTS.webhook);
    return data;
  },
};

// Super Admin side: one agency's AI Assistant, addressed by the agency id.
export const orgBotConfigApi = {
  get: async (orgId: string): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.get<BotConfigResponse>(PLATFORM_ORG_AI_ENDPOINTS.botConfig(orgId));
    return data;
  },

  update: async (orgId: string, payload: BotConfigUpdatePayload): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.put<BotConfigResponse>(PLATFORM_ORG_AI_ENDPOINTS.botConfig(orgId), payload);
    return data;
  },

  enable: async (orgId: string, mode?: BotMode): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.post<BotConfigResponse>(PLATFORM_ORG_AI_ENDPOINTS.botEnable(orgId), mode ? { mode } : {});
    return data;
  },

  disable: async (orgId: string): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.post<BotConfigResponse>(PLATFORM_ORG_AI_ENDPOINTS.botDisable(orgId));
    return data;
  },

  setMode: async (orgId: string, mode: BotMode): Promise<BotConfigResponse> => {
    const { data } = await axiosClient.put<BotConfigResponse>(PLATFORM_ORG_AI_ENDPOINTS.botMode(orgId), { mode });
    return data;
  },
};
