import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AutoMessageKey, AutoMessageUpdate } from "../types";
import { autoMessagesApi } from "./auto-messages.api";
import { messageCentreKeys } from "./use-overview";

export const autoMessagesKeys = {
  all: [...messageCentreKeys.all, "auto-messages"] as const,
  list: () => [...messageCentreKeys.all, "auto-messages", "list"] as const,
  upcoming: (key: AutoMessageKey) => [...messageCentreKeys.all, "auto-messages", "upcoming", key] as const,
};

export function useAutoMessages() {
  return useQuery({
    queryKey: autoMessagesKeys.list(),
    queryFn: () => autoMessagesApi.list(),
    staleTime: 30_000,
  });
}

/** The page tiles and the table both read these numbers. */
function useRefreshAfterWrite() {
  const qc = useQueryClient();
  return async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: autoMessagesKeys.all }),
      qc.invalidateQueries({ queryKey: messageCentreKeys.overview() }),
    ]);
  };
}

export function useSetAutoSwitch() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (vars: { key: AutoMessageKey; on: boolean }) => autoMessagesApi.setSwitch(vars.key, vars.on),
    onSuccess: refresh,
  });
}

export function useSetQuietHours() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (on: boolean) => autoMessagesApi.setQuietHours(on),
    onSuccess: refresh,
  });
}

export function useUpdateAutoMessage() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (vars: { key: AutoMessageKey; input: AutoMessageUpdate }) => autoMessagesApi.update(vars.key, vars.input),
    onSuccess: refresh,
  });
}

export function useAutoUpcoming(key: AutoMessageKey | null) {
  return useQuery({
    queryKey: autoMessagesKeys.upcoming(key ?? "booking_confirmation"),
    queryFn: () => autoMessagesApi.upcoming(key as AutoMessageKey),
    enabled: key !== null,
    staleTime: 30_000,
  });
}

export function useSendAutoTest() {
  return useMutation({ mutationFn: (key: AutoMessageKey) => autoMessagesApi.test(key) });
}
