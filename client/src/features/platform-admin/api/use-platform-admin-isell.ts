import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GrokRoutineInput, IsellLoginInput, IsellMode, IsellPauseReason } from "@/features/isell-check";
import { platformAdminIsellApi, type AdminIsellUpdate } from "./platform-admin-isell.api";

export const adminIsellKeys = {
  org: (orgId: string) => ["platform-admin", "org", orgId, "isell"] as const,
  credentials: (orgId: string) => ["platform-admin", "org", orgId, "isell", "credentials"] as const,
  tokens: () => ["platform-admin", "isell-platform", "tokens"] as const,
  routine: () => ["platform-admin", "isell-platform", "routine"] as const,
};

export function useAdminOrgIsell(orgId: string | undefined) {
  return useQuery({ queryKey: adminIsellKeys.org(orgId ?? ""), queryFn: () => platformAdminIsellApi.get(orgId as string), enabled: Boolean(orgId) });
}

/** Every change to an agency refreshes its panel, the audit tab and (the org's own booking panels read it fresh anyway). */
function useRefreshOrg(orgId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: adminIsellKeys.org(orgId) });
    qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
    qc.invalidateQueries({ queryKey: ["isell-check"] });
  };
}

export function useSetAdminIsellMode(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: (mode: IsellMode) => platformAdminIsellApi.setMode(orgId, mode), onSuccess: refresh });
}

export function useUpdateAdminIsell(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: (input: AdminIsellUpdate) => platformAdminIsellApi.update(orgId, input), onSuccess: refresh });
}

export function useConnectAdminIsell(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.connect(orgId), onSuccess: refresh });
}

export function usePauseAdminIsell(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: (reason: IsellPauseReason) => platformAdminIsellApi.pause(orgId, reason), onSuccess: refresh });
}

export function useResumeAdminIsell(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.resume(orgId), onSuccess: refresh });
}

/** The agency's login state (write-only: a hint, never the username or password) and trading name. */
export function useAdminIsellCredentials(orgId: string | undefined) {
  return useQuery({ queryKey: adminIsellKeys.credentials(orgId ?? ""), queryFn: () => platformAdminIsellApi.credentials(orgId as string), enabled: Boolean(orgId) });
}

export function useSaveAdminIsellCredentials(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: (input: IsellLoginInput) => platformAdminIsellApi.saveCredentials(orgId, input), onSuccess: refresh });
}

export function useRemoveAdminIsellCredentials(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.removeCredentials(orgId), onSuccess: refresh });
}

/** Test login passes or fails, and either way the status, trading name and mode may have changed. */
export function useTestAdminIsellLogin(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.testLogin(orgId), onSettled: refresh });
}

export function useConfirmAdminIsellTradingName(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.confirmTradingName(orgId), onSuccess: refresh });
}

export function useResetAdminIsellTradingName(orgId: string) {
  const refresh = useRefreshOrg(orgId);
  return useMutation({ mutationFn: () => platformAdminIsellApi.resetTradingName(orgId), onSuccess: refresh });
}

// The platform Grok Bot page: token and routine.
export function usePlatformIsellTokens() {
  return useQuery({ queryKey: adminIsellKeys.tokens(), queryFn: platformAdminIsellApi.tokens });
}

export function useCreatePlatformIsellToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => platformAdminIsellApi.createToken(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: adminIsellKeys.tokens() });
      qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
    },
  });
}

export function useRevokePlatformIsellToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => platformAdminIsellApi.revokeToken(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: adminIsellKeys.tokens() });
      qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
    },
  });
}

export function usePlatformIsellRoutine() {
  return useQuery({ queryKey: adminIsellKeys.routine(), queryFn: platformAdminIsellApi.routine });
}

export function useSavePlatformIsellRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GrokRoutineInput) => platformAdminIsellApi.saveRoutine(input),
    onSuccess: (saved) => {
      qc.setQueryData(adminIsellKeys.routine(), saved);
      qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
    },
  });
}

export function useTestPlatformIsellRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => platformAdminIsellApi.testRoutine(),
    onSettled: () => qc.invalidateQueries({ queryKey: adminIsellKeys.routine() }),
  });
}
