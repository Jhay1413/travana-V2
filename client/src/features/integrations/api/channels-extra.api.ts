import axiosClient from "@/api/client/axios-client";
import { CHANNEL_ACTIVITY_ENDPOINTS, CHANNEL_WORKSPACE_ENDPOINTS } from "@/api/endpoints";
import type { IntegrationsActivity } from "@shared/integrations/integrations-activity.contract";
import type { ChannelHealth, ChannelWorkspaceStatus, DelegateConnectInput, DelegateConnectResult } from "../types";

const BASE = "/api/v2/channels";

export const channelsExtraApi = {
  status: async (): Promise<ChannelWorkspaceStatus> => {
    const { data } = await axiosClient.get<ChannelWorkspaceStatus>(`${BASE}/status`);
    return { provisioned: data.provisioned === true };
  },
  setUpWorkspace: async (): Promise<ChannelWorkspaceStatus> => {
    const { data } = await axiosClient.post<ChannelWorkspaceStatus>(CHANNEL_WORKSPACE_ENDPOINTS.create);
    return data;
  },
  health: async (): Promise<ChannelHealth> => {
    const { data } = await axiosClient.get<ChannelHealth>(`${BASE}/health`);
    return data;
  },
  activity: async (): Promise<IntegrationsActivity> => {
    const { data } = await axiosClient.get<IntegrationsActivity>(CHANNEL_ACTIVITY_ENDPOINTS.activity);
    return data;
  },
  delegate: async (input: DelegateConnectInput): Promise<DelegateConnectResult> => {
    const { data } = await axiosClient.post<DelegateConnectResult>(`${BASE}/connect-token/delegate`, input);
    return data;
  },
};
