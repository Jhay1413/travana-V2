import { useMutation, useQueryClient } from "@tanstack/react-query";
import { organizationKeys } from "@/features/organization/api/use-organization-queries";
import { inviteKeys } from "@/features/invite/api/use-invite-queries";
import { userKeys } from "@/hooks/queries";
import { selfRolesKeys } from "@/hooks/mutations/use-self-roles-mutations";
import { authKeys } from "@/hooks/queries/use-auth-queries";
import { teamApi } from "./team.api";
import type { MemberProfilePatch, RemoveMemberInput } from "../types";

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "remove"],
    mutationFn: ({ userId, ...input }: RemoveMemberInput & { userId: string }) => teamApi.removeMember(userId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: organizationKeys.members() });
      qc.invalidateQueries({ queryKey: userKeys.lists() });
      // Deals, tasks, tickets and clients just changed hands.
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["tickets"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["clients"] });
      qc.invalidateQueries({ queryKey: ["neon-clients"] });
      qc.invalidateQueries({ queryKey: ["enquiries"] });
      qc.invalidateQueries({ queryKey: ["quotes"] });
    },
  });
}

export function useUpdateMemberProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "profile"],
    mutationFn: ({ userId, ...patch }: MemberProfilePatch & { userId: string }) =>
      teamApi.updateMemberProfile(userId, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: organizationKeys.members() });
      qc.invalidateQueries({ queryKey: userKeys.lists() });
    },
  });
}

/** Adds or removes the Agent role on top of an owner's or manager's main role. */
export function useSetMemberSells() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "sells"],
    mutationFn: ({ userId, sells }: { userId: string; sells: boolean; self: boolean }) =>
      teamApi.setMemberSells(userId, sells),
    // Returned so the switch stays pending until the roster shows the new role.
    onSuccess: (_data, { self }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: organizationKeys.members() }),
        // A pending manager's tick is read from the invite list.
        qc.invalidateQueries({ queryKey: inviteKeys.pending() }),
        // My own roles drive my menu.
        ...(self
          ? [
              qc.invalidateQueries({ queryKey: selfRolesKeys.all }),
              qc.invalidateQueries({ queryKey: authKeys.currentUser() }),
            ]
          : []),
      ]),
  });
}
