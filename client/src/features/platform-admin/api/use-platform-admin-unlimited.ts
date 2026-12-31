import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { platformAdminApi, type UnlimitedFlags } from "./platform-admin.api";

const key = (orgId: string) => ["platform-admin", "unlimited", orgId] as const;

export function useAdminUnlimited(orgId: string) {
  return useQuery({ queryKey: key(orgId), queryFn: () => platformAdminApi.getUnlimited(orgId), enabled: !!orgId });
}

export function useUpdateAdminUnlimited(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<UnlimitedFlags>) => platformAdminApi.updateUnlimited(orgId, patch),
    // The usage and text credit figures on the same page are worked out from these switches.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
