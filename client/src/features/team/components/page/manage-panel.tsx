import { Loader2, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { OrgMember } from "@/features/organization/api/organization.api";
import type { HomeworkerListItem } from "@/features/homeworkers";
import { HOMEWORKER_ROLE_LOCK_HINT } from "../../lib/role-helpers";
import { inviteSellsControl, sellsControl } from "../../lib/member-status";
import { permissionRows, canSentence } from "../../lib/team-permissions";
import type { ShopRef } from "../../lib/team-rows";
import { shopLabel } from "../../lib/team-rows";
import { PAGE_ROLES, isAssignableInPanel, roleHelp, roleName } from "../../lib/team-roles";
import { useManageDraft } from "../../state/use-manage-draft";
import type { TeamRow } from "../../types";
import { ConfirmDialog } from "../dialogs/confirm-dialog";
import { PermissionList } from "./permission-list";
import { SellsSwitch } from "./sells-switch";
import { Avatar, Chip, FOCUS, SEG_GROUP, SegButton, StatusMark } from "./team-bits";

export interface ManagePanelActions {
  onPause: (member: OrgMember) => void;
  onRestore: (member: OrgMember) => void;
  onEditDetails: (member: OrgMember) => void;
  onRemove: (member: OrgMember) => void;
  onArchive: (member: OrgMember) => void;
  onResend: (row: TeamRow) => void;
  onCancelInvite: (row: TeamRow) => void;
}

interface ManagePanelProps extends ManagePanelActions {
  row: TeamRow;
  index: number;
  member: OrgMember | null;
  shops: ShopRef[];
  isAdmin: boolean;
  currentUserId: string | null;
  homeworker: HomeworkerListItem | null;
  canArchive: boolean;
  /** An action elsewhere (resend, restore) is running. */
  busy: boolean;
}

const LINK = "cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold underline-offset-2 hover:underline";

/** The right-hand card for the selected person. Mount with key={row.id} so each person starts with a clean draft. */
export function ManagePanel(props: ManagePanelProps) {
  const { row, index, member, shops, isAdmin, currentUserId, homeworker, canArchive, busy } = props;
  const m = useManageDraft({ row, member, shops, isAdmin, currentUserId, homeworker });
  const self = !!currentUserId && row.id === currentUserId;
  const isInvite = row.kind === "invite";
  const suspended = row.status === "paused";
  const locked = !m.rights.role || m.saving;

  const role = m.effective.role;
  const heldRoles = [role, ...row.roles.slice(1)];
  const perms = permissionRows(heldRoles);
  const referral = role === "referral_agent";

  const roleOptions = PAGE_ROLES.filter((r) => isAssignableInPanel(r, m.baseline.role));
  let roleHint = roleHelp(role);
  if (isInvite) {
    // A pending manager's "Also sells" switch works now, so only the main role has to wait.
    const waits = row.roles[0] === "branch_manager" ? "The main role" : "Roles";
    roleHint = `${roleHint} ${waits} can be changed once they accept.`.trim();
  }
  else if (!isAdmin) roleHint = "Only the owner can change roles.";
  else if (self) roleHint = "You can't change your own role.";
  else if (row.homeworker) roleHint = HOMEWORKER_ROLE_LOCK_HINT;
  else if (suspended) roleHint = "Restore access before changing the role.";

  const worksFromLine = row.homeworker ? "Home" : row.worksFrom;
  const line = [roleName(row.roles[0]), worksFromLine, row.seen].filter(Boolean).join(" · ");

  let sells = member && !isInvite ? sellsControl(member, { isAdmin, suspended }) : null;
  if (isInvite) sells = inviteSellsControl(row.roles, { isAdmin });

  const canPause = !!member && isAdmin && !self && !isInvite;
  const showShare = row.kind === "member" && row.homeworker && (isAdmin || !!homeworker);

  return (
    <section
      aria-labelledby="who"
      className="flex min-w-0 flex-[1_1_380px] flex-col gap-[18px] rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]"
      data-testid="manage-panel"
      data-user-id={row.id}
    >
      <div className="flex items-center gap-3.5">
        <Avatar name={row.name} index={index} size={56} />
        <div className="min-w-0 flex-1">
          <h2 id="who" className="m-0 truncate text-[18px] font-semibold" data-testid="manage-name">
            {row.name}
            {self && <span className="ml-1.5 text-[12px] font-normal text-[#4B5563]">(you)</span>}
          </h2>
          <div className="text-[13px] text-[#4B5563]" data-testid="manage-line">
            {line}
          </div>
        </div>
        <StatusMark status={row.status} testId="manage-status" />
      </div>

      <div>
        <div className="mb-2 text-[13px] font-semibold">Role</div>
        <div role="group" aria-label="Role" className={cn(SEG_GROUP, "gap-1")}>
          {roleOptions.map((r) => (
            <SegButton
              key={r}
              on={role === r}
              disabled={locked}
              onClick={() => m.setRole(r)}
              testId={`manage-role-${r}`}
            >
              {roleName(r)}
            </SegButton>
          ))}
        </div>
        <p className="mb-0 mt-2 text-[12px] text-[#4B5563]" data-testid="manage-role-help">
          {roleHint}
        </p>
        {sells && <SellsSwitch userId={row.id} name={row.name} self={self} control={sells} disabled={m.saving} />}
      </div>

      <div>
        <div className="mb-2 text-[13px] font-semibold">Works from</div>
        <div role="group" aria-label="Works from" className="flex flex-wrap gap-1.5">
          {row.homeworker ? (
            <Chip on disabled onClick={() => undefined} testId="manage-base-home" title="Homeworkers work from home">
              From home
            </Chip>
          ) : (
            <>
              {shops.map((s) => (
                <Chip
                  key={s.id}
                  on={m.effective.shopIds.includes(s.id)}
                  disabled={!m.rights.shops || m.saving}
                  onClick={() => m.toggleShop(s.id)}
                  testId={`manage-base-${s.id}`}
                >
                  {shopLabel(s.name)}
                </Chip>
              ))}
              <Chip on={false} disabled onClick={() => undefined} testId="manage-base-home" title="From home is for homeworkers, who are added by invite">
                From home
              </Chip>
            </>
          )}
        </div>
        {!row.homeworker && shops.length === 0 && <p className="mb-0 mt-2 text-[12px] text-[#4B5563]">No shops set up yet.</p>}
        {!row.homeworker && (
          <p className="mb-0 mt-2 text-[12px] text-[#4B5563]">From home is for homeworkers, who are added by invite.</p>
        )}
        {m.shopHint && (
          <p className="mb-0 mt-1 text-[12px] font-semibold text-[#B45309]" role="status" data-testid="manage-shop-hint">
            {m.shopHint}
          </p>
        )}
      </div>

      <div>
        <div className="text-[13px] font-semibold">What they can do</div>
        <PermissionList rows={perms} referral={referral} referralTestId="manage-referral-note" />
      </div>

      {showShare && (
        <label className="flex items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-[13px] font-semibold">
          Commission share they keep, %
          <Input
            type="text"
            inputMode="decimal"
            value={m.effective.share}
            onChange={(e) => m.setShare(e.target.value)}
            disabled={!m.rights.share || m.saving}
            aria-invalid={m.shareError ? true : undefined}
            className="h-11 w-[90px] rounded-[10px] border-[#CBD5E1] bg-white px-3 text-right text-[16px]"
            data-testid="manage-share"
          />
        </label>
      )}
      {showShare && m.shareError && (
        <p className="-mt-3 mb-0 text-[12px] font-semibold text-[#B91C1C]" data-testid="manage-share-error">
          {m.shareError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {isAdmin && !isInvite && (
          <button
            type="button"
            onClick={m.requestSave}
            disabled={!m.canSave}
            data-testid="manage-save"
            className={cn(
              "inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl border-0 bg-[#F59E0B] px-[22px] font-bold text-[#1F2D44] disabled:cursor-not-allowed disabled:opacity-50",
              FOCUS,
            )}
          >
            {m.saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save changes
          </button>
        )}
        {canPause && member && (
          <button
            type="button"
            disabled={busy || m.saving}
            onClick={() => (suspended ? props.onRestore(member) : props.onPause(member))}
            data-testid="manage-access"
            className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-4 font-semibold text-[#1F2937] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
          >
            {suspended ? "Restore access" : "Pause access"}
          </button>
        )}
        {isInvite && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => props.onCancelInvite(row)}
              data-testid="manage-access"
              className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-4 font-semibold text-[#1F2937] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
            >
              Cancel invite
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => props.onResend(row)}
              data-testid="manage-resend"
              className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-4 font-semibold text-[#1F2937] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
            >
              Resend invite
            </button>
          </>
        )}
        <span role="status" className="text-[13px] font-semibold text-[#047857]" data-testid="manage-saved">
          {m.saved ? "Saved." : ""}
        </span>
      </div>

      {m.error && (
        <p role="alert" className="m-0 text-[13px] font-semibold text-[#B91C1C]" data-testid="manage-error">
          {m.error}
        </p>
      )}

      {!isInvite && member && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" onClick={() => props.onEditDetails(member)} data-testid="manage-edit-details" className={cn(LINK, "text-[#B45309] hover:text-[#92400E]", FOCUS)}>
            {isAdmin && !self ? "Edit name and phone" : "View details"}
          </button>
          {isAdmin && !self && !row.homeworker && (
            <button type="button" onClick={() => props.onRemove(member)} data-testid="manage-remove" className={cn(LINK, "text-[#B91C1C]", FOCUS)}>
              Remove from team
            </button>
          )}
          {isAdmin && !self && row.homeworker && canArchive && (
            <button type="button" onClick={() => props.onArchive(member)} data-testid="manage-archive" className={cn(LINK, "text-[#B91C1C]", FOCUS)}>
              Archive homeworker
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={m.confirm}
        title={`Change ${row.name} to ${roleName(role)}?`}
        confirmLabel="Change role"
        pending={m.saving}
        onConfirm={m.confirmSave}
        onClose={m.cancelConfirm}
        icon={<Users className="h-5 w-5" />}
        testId="manage-role-confirm"
      >
        {role === "referral_agent"
          ? "They will only use the referral hub."
          : `Access follows the role, so they will be able to: ${canSentence([role])}.`}{" "}
        The change applies when you confirm, together with your other edits.
      </ConfirmDialog>
    </section>
  );
}

/** Shown when no one is visible under the current search or filter. */
export function ManageEmpty() {
  return (
    <section
      className="flex min-w-0 flex-[1_1_380px] flex-col gap-2 rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]"
      data-testid="manage-empty"
    >
      <h2 className="m-0 text-[18px] font-semibold">No one to manage</h2>
      <p className="m-0 text-[13px] text-[#4B5563]">Change the search or filter to pick someone from the team.</p>
    </section>
  );
}
