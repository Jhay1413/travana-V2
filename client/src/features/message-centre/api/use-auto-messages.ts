import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { AutoMessageKey, AutoMessageUpdate, AutoMessagesView } from "../types";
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

/** The page tiles and the table both read these numbers. Only the table is waited for; the tiles catch up on their own. */
function refreshAfterWrite(qc: QueryClient): Promise<void> {
  void qc.invalidateQueries({ queryKey: messageCentreKeys.overview() });
  return qc.invalidateQueries({ queryKey: autoMessagesKeys.all });
}

function useRefreshAfterWrite() {
  const qc = useQueryClient();
  return () => refreshAfterWrite(qc);
}

type UpdateVars = { key: AutoMessageKey; input: AutoMessageUpdate };

function setListChannel(qc: QueryClient, channel: AutoMessagesView["channel"]): void {
  qc.setQueryData<AutoMessagesView>(autoMessagesKeys.list(), (view) => (view ? { ...view, channel } : view));
}

/**
 * A channel change shows at once and is put back if the save fails. It does not wait for the list to be read again
 * (the server asks SendSeven for that). Every other change still waits, so the editor sees the saved values.
 */
export function updateAutoMessageOptions(qc: QueryClient) {
  return {
    mutationFn: (vars: UpdateVars) => autoMessagesApi.update(vars.key, vars.input),
    onMutate: async (vars: UpdateVars) => {
      const { channel } = vars.input;
      if (!channel) return { previous: undefined };
      await qc.cancelQueries({ queryKey: autoMessagesKeys.list() });
      const previous = qc.getQueryData<AutoMessagesView>(autoMessagesKeys.list())?.channel;
      setListChannel(qc, channel);
      return { previous };
    },
    onError: (_error: Error, _vars: UpdateVars, context: { previous: AutoMessagesView["channel"] | undefined } | undefined) => {
      if (!context?.previous) return;
      setListChannel(qc, context.previous);
      void refreshAfterWrite(qc);
    },
    onSuccess: (_item: unknown, vars: UpdateVars): Promise<void> | undefined => {
      const refreshed = refreshAfterWrite(qc);
      if (vars.input.channel) return undefined;
      return refreshed;
    },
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
  return useMutation(updateAutoMessageOptions(useQueryClient()));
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
