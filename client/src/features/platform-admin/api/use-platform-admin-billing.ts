import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BillingMode } from "@shared/billing/billing-account.contract";
import type { PlatformCreditInput } from "@shared/billing/platform-admin-billing.contract";
import { platformAdminBillingApi } from "./platform-admin-billing.api";

export const adminOrgBillingKeys = {
  detail: (orgId: string) => ["platform-admin", "org", orgId, "billing"] as const,
};

export function useAdminOrgBilling(orgId: string | undefined) {
  return useQuery({
    queryKey: adminOrgBillingKeys.detail(orgId ?? ""),
    queryFn: () => platformAdminBillingApi.get(orgId as string),
    enabled: Boolean(orgId),
  });
}

/** Every billing action refreshes the panel, the org header (plan) and the audit tab. */
function useRefreshAfterAction(orgId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: adminOrgBillingKeys.detail(orgId) });
    // A resync can change the plan the header shows.
    qc.invalidateQueries({ queryKey: ["platform-admin", "org", orgId], exact: true });
    qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
    qc.invalidateQueries({ queryKey: ["platform-admin", "orgs"] });
  };
}

export function useSetOrgBillingMode(orgId: string) {
  const refresh = useRefreshAfterAction(orgId);
  return useMutation({ mutationFn: (mode: BillingMode) => platformAdminBillingApi.setMode(orgId, mode), onSuccess: refresh });
}

export function useResyncOrgBilling(orgId: string) {
  const refresh = useRefreshAfterAction(orgId);
  return useMutation({ mutationFn: () => platformAdminBillingApi.resync(orgId), onSuccess: refresh });
}

export function useGrantOrgCredit(orgId: string) {
  const refresh = useRefreshAfterAction(orgId);
  return useMutation({ mutationFn: (input: PlatformCreditInput) => platformAdminBillingApi.grantCredit(orgId, input), onSuccess: refresh });
}
