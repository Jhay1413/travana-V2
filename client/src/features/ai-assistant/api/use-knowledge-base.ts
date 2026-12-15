import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { knowledgeBaseApi } from "./knowledge-base.api";
import type { KbEntryCreatePayload, KbEntryUpdatePayload } from "../types";

export const knowledgeBaseKeys = {
  all: ["knowledge-base"] as const,
  list: (orgId: string) => [...knowledgeBaseKeys.all, "list", orgId] as const,
};

export function useKnowledgeBase(orgId: string) {
  return useQuery({
    queryKey: knowledgeBaseKeys.list(orgId),
    queryFn: () => knowledgeBaseApi.getAll(orgId),
    enabled: !!orgId,
  });
}

export function useCreateKbEntry(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: KbEntryCreatePayload) => knowledgeBaseApi.create(orgId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: knowledgeBaseKeys.list(orgId) });
    },
  });
}

export function useUpdateKbEntry(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: KbEntryUpdatePayload }) => knowledgeBaseApi.update(orgId, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: knowledgeBaseKeys.list(orgId) });
    },
  });
}

export function useDeleteKbEntry(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => knowledgeBaseApi.delete(orgId, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: knowledgeBaseKeys.list(orgId) });
    },
  });
}
