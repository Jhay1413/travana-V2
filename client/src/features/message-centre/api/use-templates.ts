import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hasWaiting } from "../lib/template-list";
import type { MessageDetailKey, TemplateDraftInput } from "../types";
import { messageCentreKeys } from "./use-overview";
import { templatesApi } from "./templates.api";

export const templatesKeys = {
  all: [...messageCentreKeys.all, "templates"] as const,
  list: (channelId: string) => [...messageCentreKeys.all, "templates", "list", channelId] as const,
};

/** Templates for one WhatsApp number. Re-checks every 30 seconds while something is with Meta. */
export function useMessageTemplates(channelId: string | null) {
  return useQuery({
    queryKey: templatesKeys.list(channelId ?? ""),
    queryFn: () => templatesApi.list(channelId as string),
    enabled: !!channelId,
    staleTime: 30_000,
    refetchInterval: (query) => (hasWaiting(query.state.data?.items) ? 30_000 : false),
  });
}

/** After any write the list and the page tiles are stale. */
function useRefreshAfterWrite() {
  const qc = useQueryClient();
  return async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: templatesKeys.all }),
      qc.invalidateQueries({ queryKey: messageCentreKeys.overview() }),
    ]);
  };
}

export function useSyncTemplates() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (channelId: string) => templatesApi.sync(channelId),
    onSuccess: refresh,
  });
}

export interface SaveDraftVars {
  /** Present when the draft already exists (PUT); absent creates it (POST). */
  draftId: string | null;
  input: TemplateDraftInput;
}

/** Saves a draft only. Sending is a separate step so a failed send never hides that the save worked. */
export function useSaveTemplateDraft() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: ({ draftId, input }: SaveDraftVars) =>
      draftId ? templatesApi.updateDraft(draftId, input) : templatesApi.createDraft(input),
    onSuccess: refresh,
  });
}

export function useSubmitTemplateDraft() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (draftId: string) => templatesApi.submitDraft(draftId),
    onSuccess: refresh,
  });
}

export function useSaveLiveDetails() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (vars: { templateId: string; channelId: string; details: MessageDetailKey[] }) =>
      templatesApi.saveLiveDetails(vars.templateId, vars.channelId, vars.details),
    onSuccess: refresh,
  });
}

export type DeleteTarget = { kind: "draft"; draftId: string } | { kind: "live"; templateId: string; channelId: string };

export function useDeleteTemplate() {
  const refresh = useRefreshAfterWrite();
  return useMutation({
    mutationFn: (target: DeleteTarget) =>
      target.kind === "draft" ? templatesApi.deleteDraft(target.draftId) : templatesApi.deleteLive(target.templateId, target.channelId),
    onSuccess: refresh,
  });
}
