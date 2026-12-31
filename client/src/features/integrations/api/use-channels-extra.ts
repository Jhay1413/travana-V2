import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { channelsKeys } from "@/features/conversations";
import { channelsExtraApi } from "./channels-extra.api";
import type { DelegateConnectInput } from "../types";

export const integrationsKeys = {
  status: () => [...channelsKeys.all, "status"] as const,
  health: () => [...channelsKeys.all, "health"] as const,
  activity: () => [...channelsKeys.all, "activity"] as const,
};

export function useChannelWorkspaceStatus() {
  return useQuery({
    queryKey: integrationsKeys.status(),
    queryFn: () => channelsExtraApi.status(),
    staleTime: 60_000,
  });
}

/** Creates the messaging workspace; every channel query (status, channels, types, health) is then read again. */
export function useSetUpMessaging() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => channelsExtraApi.setUpWorkspace(),
    onSuccess: () => qc.invalidateQueries({ queryKey: channelsKeys.all }),
  });
}

export function useChannelHealth(enabled = true) {
  return useQuery({
    queryKey: integrationsKeys.health(),
    queryFn: () => channelsExtraApi.health(),
    enabled,
    staleTime: 30_000,
  });
}

/** Recent activity and this week's automatic-message count. Under channelsKeys, so a disconnect or a return to the tab refreshes it. */
export function useChannelActivity(enabled = true) {
  return useQuery({
    queryKey: integrationsKeys.activity(),
    queryFn: () => channelsExtraApi.activity(),
    enabled,
    staleTime: 30_000,
  });
}

export function useDelegateConnect() {
  return useMutation({
    mutationFn: (input: DelegateConnectInput) => channelsExtraApi.delegate(input),
  });
}
