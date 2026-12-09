import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { BranchOption } from "../../lib/invite-rows";
import { HOME_BASE, inviteSentence } from "../../lib/invite-card";
import { shopLabel } from "../../lib/team-rows";
import { roleName } from "../../lib/team-roles";
import type { InviteCardApi } from "../../state/use-invite-card";
import { Chip, FOCUS } from "./team-bits";
import { cn } from "@/lib/utils";

const INPUT = "h-11 rounded-xl border-[#CBD5E1] bg-white px-3 text-[15px]";

interface TeamInviteCardProps {
  invite: InviteCardApi;
  branches: BranchOption[];
  lockedBranchId: string | null;
  onMore: () => void;
}

/** The inline "Invite a team member" card. */
export function TeamInviteCard({ invite, branches, lockedBranchId, onMore }: TeamInviteCardProps) {
  const { draft } = invite;
  // A branch manager can only invite into their own shop, so only that chip is shown.
  const shops = lockedBranchId ? branches.filter((b) => b.id === lockedBranchId) : branches;
  const canHome = invite.roleChips.includes("homeworker");
  const homeworker = draft.role === "homeworker";

  return (
    <section
      aria-labelledby="inv"
      className="flex flex-col gap-4 rounded-[20px] border border-[#FDE68A] bg-white p-[22px] shadow-[0_10px_30px_rgba(15,27,46,.08)]"
      data-testid="team-invite-card"
    >
      <div className="flex items-center justify-between gap-2.5">
        <h2 id="inv" className="m-0 text-[18px] font-semibold">
          Invite a team member
        </h2>
        <button
          type="button"
          onClick={invite.close}
          data-testid="team-invite-cancel"
          className={cn("min-h-[40px] cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-3.5 font-semibold", FOCUS)}
        >
          Cancel
        </button>
      </div>

      <div className="flex flex-wrap gap-4">
        <label className="flex flex-[1_1_240px] flex-col gap-1.5 text-[13px] font-semibold">
          Full name
          <Input type="text" value={draft.name} onChange={(e) => invite.setName(e.target.value)} className={INPUT} data-testid="team-invite-name" />
        </label>
        <label className="flex flex-[1_1_280px] flex-col gap-1.5 text-[13px] font-semibold">
          Email address
          <Input type="email" value={draft.email} onChange={(e) => invite.setEmail(e.target.value)} className={INPUT} data-testid="team-invite-email" />
        </label>
      </div>

      <div className="flex flex-wrap gap-6">
        <div>
          <div className="mb-2 text-[13px] font-semibold">Role</div>
          <div role="group" aria-label="Role" className="flex flex-wrap gap-1.5">
            {invite.roleChips.map((r) => (
              <Chip key={r} on={draft.role === r} onClick={() => invite.pickRole(r)} testId={`team-invite-role-${r}`}>
                {roleName(r)}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold">Works from</div>
          <div role="group" aria-label="Works from" className="flex flex-wrap gap-1.5">
            {shops.map((b) => (
              <Chip key={b.id} on={draft.base === b.id} onClick={() => invite.pickBase(b.id)} testId={`team-invite-base-${b.id}`}>
                {shopLabel(b.name)}
              </Chip>
            ))}
            {canHome && (
              <Chip on={draft.base === HOME_BASE} onClick={() => invite.pickBase(HOME_BASE)} testId="team-invite-base-home">
                From home
              </Chip>
            )}
          </div>
        </div>
      </div>

      {homeworker && (
        <label className="flex max-w-[460px] items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-[13px] font-semibold">
          Commission share they keep, %
          <Input
            type="text"
            inputMode="decimal"
            value={invite.share.value}
            onChange={(e) => invite.share.setValue(e.target.value)}
            aria-invalid={invite.share.error ? true : undefined}
            className="h-11 w-[90px] rounded-[10px] border-[#CBD5E1] bg-white px-3 text-right text-[16px]"
            data-testid="team-invite-share"
          />
        </label>
      )}

      <p className="m-0 text-[13px] text-[#4B5563]" data-testid="team-invite-note">
        {inviteSentence(draft.role)}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={invite.send}
          disabled={invite.pending}
          data-testid="team-invite-send"
          className={cn("inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl border-0 bg-[#1F2D44] px-6 font-bold text-white disabled:cursor-not-allowed disabled:opacity-70", FOCUS)}
        >
          {invite.pending && <Loader2 className="h-4 w-4 animate-spin" />}
          Send invite
        </button>
        <span role="status" className="text-[13px] font-semibold text-[#B91C1C]" data-testid="team-invite-error">
          {invite.error}
        </span>
        <button
          type="button"
          onClick={onMore}
          data-testid="team-invite-more"
          className={cn("ml-auto cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#B45309] hover:text-[#92400E] hover:underline", FOCUS)}
        >
          Invite several people at once
        </button>
      </div>
    </section>
  );
}
