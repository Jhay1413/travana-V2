import { useMutation, useQueryClient } from "@tanstack/react-query";
import { inviteApi, type AcceptInvitePayload, type SendInvitePayload } from "./invite.api";
import { inviteKeys } from "./use-invite-queries";
import { invalidateHomeworkerData } from "@/features/homeworkers/api/invalidate";
import { organizationKeys } from "@/features/organization/api/use-organization-queries";

export function useSendInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "invite-send"],
    mutationFn: (payload: SendInvitePayload) => inviteApi.send(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: inviteKeys.pending() });
      qc.invalidateQueries({ queryKey: organizationKeys.members() });
      // A homeworker invite creates a branch; keep homeworker lists and the overview fresh.
      invalidateHomeworkerData(qc);
    },
  });
}

export function useResendInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "invite-resend"],
    mutationFn: (userId: string) => inviteApi.resend(userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: inviteKeys.pending() }),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["team", "invite-revoke"],
    mutationFn: (userId: string) => inviteApi.revoke(userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: inviteKeys.pending() });
      qc.invalidateQueries({ queryKey: organizationKeys.members() });
      // Revoking a pending homeworker invite deletes their empty branch.
      invalidateHomeworkerData(qc);
    },
  });
}

export function useAcceptInvite() {
  return useMutation({
    mutationFn: (payload: AcceptInvitePayload) => inviteApi.accept(payload),
  });
}
