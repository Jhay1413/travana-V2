import { useMutation, useQueryClient } from "@tanstack/react-query";
import { organizationApi, type OrganizationUpdate } from "./organization.api";
import { organizationKeys } from "./use-organization-queries";

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: OrganizationUpdate) => organizationApi.updateMine(patch),
    onSuccess: (data) => {
      qc.setQueryData(organizationKeys.current(), data);
      qc.invalidateQueries({ queryKey: organizationKeys.current() });
    },
  });
}

export function useUpdateMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "role"],
    mutationFn: ({ userId, orgRole }: { userId: string; orgRole: string }) =>
      organizationApi.updateMemberRole(userId, orgRole),
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.members() }),
  });
}

export function useSetMemberSuspended() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "suspended"],
    mutationFn: ({ userId, suspended, notify }: { userId: string; suspended: boolean; notify?: boolean }) =>
      organizationApi.setMemberSuspended(userId, suspended, notify),
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.members() }),
  });
}

export function useAssignMemberBranch() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "assign-shop"],
    mutationFn: ({ userId, branchId, orgRole }: { userId: string; branchId: string; orgRole?: string }) =>
      organizationApi.assignBranch(userId, branchId, orgRole),
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.members() }),
  });
}

export function useUnassignMemberBranch() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "unassign-shop"],
    mutationFn: ({ userId, branchId }: { userId: string; branchId: string }) =>
      organizationApi.unassignBranch(userId, branchId),
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.members() }),
  });
}
