import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage, requestErrorStatus } from "@/lib/request-error";
import { useInviteHomeworker, useShareInput } from "@/features/homeworkers";
import { useSendInvite } from "@/features/invite/api/use-invite-mutations";
import type { InviteOrgRole } from "@/features/invite/api/invite.api";
import {
  draftToRow,
  initialDraft,
  inviteRoleChips,
  pickBase,
  pickRole,
  validateDraft,
  type InviteDraft,
} from "../lib/invite-card";
import { rowToInviteBody, type ValidationContext } from "../lib/invite-rows";
import { splitName } from "../lib/invite-name";

const SEATS_FULL = "No seats left on your plan. Ask us to add more before inviting.";

function userIdOf(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const id = (data as { userId?: unknown }).userId;
  return typeof id === "string" ? id : null;
}

/** State and sending for the inline invite card. Homeworkers go through the homeworker invite endpoint. */
export function useInviteCard(ctx: ValidationContext, opts: { onSent: (userId: string | null) => void }) {
  const { toast } = useToast();
  const sendInvite = useSendInvite();
  const sendHomeworker = useInviteHomeworker();
  const share = useShareInput();

  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState<InviteDraft>(() => initialDraft(ctx.allowedRoles, ""));
  const [error, setError] = useState("");

  const defaultShopId = ctx.lockedBranchId ?? ctx.branches.find((b) => b.isDefault)?.id ?? ctx.branches[0]?.id ?? "";
  const roleChips = useMemo(() => inviteRoleChips(ctx.allowedRoles), [ctx.allowedRoles]);

  // Until a shop is picked, follow the default shop (the branch list may load after first paint).
  const draft: InviteDraft = useMemo(
    () => (raw.role === "homeworker" || raw.base ? raw : { ...raw, base: defaultShopId }),
    [raw, defaultShopId],
  );

  const edit = useCallback((next: InviteDraft) => {
    setRaw(next);
    setError("");
  }, []);

  const reset = useCallback(() => {
    setRaw(initialDraft(ctx.allowedRoles, ""));
    setError("");
    share.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.allowedRoles]);

  const pending = sendInvite.isPending || sendHomeworker.isPending;

  const send = useCallback(() => {
    const problem = validateDraft(draft, ctx);
    if (problem) {
      setError(problem);
      return;
    }
    const homeworker = draft.role === "homeworker";
    if (homeworker && share.error) {
      setError(share.error);
      return;
    }
    setError("");
    const email = draft.email.trim();
    const done = (data: unknown) => {
      toast({ title: "Invite sent", description: `${email} will receive an email shortly.` });
      reset();
      setOpen(false);
      opts.onSent(userIdOf(data));
    };
    const fail = (err: unknown) =>
      setError(requestErrorMessage(err, requestErrorStatus(err) === 409 ? SEATS_FULL : "Couldn't send the invite"));

    if (homeworker) {
      const { firstName, lastName } = splitName(draft.name);
      sendHomeworker.mutate(
        { email, ...(firstName ? { firstName } : {}), ...(lastName ? { lastName } : {}), profitSharePercent: share.value.trim() },
        { onSuccess: done, onError: fail },
      );
      return;
    }
    sendInvite.mutate(rowToInviteBody(draftToRow(draft)), { onSuccess: done, onError: fail });
  }, [draft, ctx, share.error, share.value, toast, reset, opts, sendHomeworker, sendInvite]);

  return {
    open,
    draft,
    error,
    pending,
    roleChips,
    share,
    toggle: () => {
      setOpen((o) => !o);
      setError("");
    },
    close: () => {
      setOpen(false);
      setError("");
    },
    setName: (name: string) => edit({ ...draft, name }),
    setEmail: (email: string) => edit({ ...draft, email }),
    pickRole: (role: InviteOrgRole) => edit(pickRole(draft, role, defaultShopId)),
    pickBase: (base: string) => edit(pickBase(draft, base, ctx.allowedRoles)),
    send,
  };
}

export type InviteCardApi = ReturnType<typeof useInviteCard>;

