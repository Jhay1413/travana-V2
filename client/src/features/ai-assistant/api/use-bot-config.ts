import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { botConfigApi, orgBotConfigApi } from "./bot-config.api";
import type { BotConfigUpdatePayload, BotMode } from "../types";

export const botConfigKeys = {
  all: ["bot-config"] as const,
  detail: () => [...botConfigKeys.all, "detail"] as const,
  org: (orgId: string) => [...botConfigKeys.all, "org", orgId] as const,
};

// Agency side (Integrations "Real-time messages" card).
export function useBotConfig() {
  return useQuery({
    queryKey: botConfigKeys.detail(),
    queryFn: botConfigApi.get,
  });
}

export function useConnectWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => botConfigApi.connectWebhook(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.detail() });
    },
  });
}

export function useDisconnectWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => botConfigApi.disconnectWebhook(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.detail() });
    },
  });
}

// Super Admin side: one agency's AI Assistant.
export function useOrgBotConfig(orgId: string) {
  return useQuery({
    queryKey: botConfigKeys.org(orgId),
    queryFn: () => orgBotConfigApi.get(orgId),
    enabled: !!orgId,
  });
}

export function useUpdateOrgBotConfig(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BotConfigUpdatePayload) => orgBotConfigApi.update(orgId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.org(orgId) });
    },
  });
}

export function useEnableOrgBot(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mode?: BotMode) => orgBotConfigApi.enable(orgId, mode),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.org(orgId) });
    },
  });
}

export function useDisableOrgBot(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => orgBotConfigApi.disable(orgId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.org(orgId) });
    },
  });
}

export function useSetOrgBotMode(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mode: BotMode) => orgBotConfigApi.setMode(orgId, mode),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: botConfigKeys.org(orgId) });
    },
  });
}
