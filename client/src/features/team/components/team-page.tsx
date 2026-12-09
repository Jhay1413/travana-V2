import { useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Users } from "lucide-react";
import { NoOrganisationCard } from "@/components/shared/no-organisation-card";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { useHomeworkers } from "@/features/homeworkers";
import { useOrgSeats } from "@/features/organization/api/use-organization-queries";
import { usePendingInvites } from "@/features/invite/api/use-invite-queries";
import { useResendInvite, useRevokeInvite } from "@/features/invite/api/use-invite-mutations";
import { lockRowsToBranch } from "../lib/invite-rows";
import { isNoOrganisation } from "../lib/no-organisation";
import { readInviteFile } from "../lib/parse-sheet";
import { buildRows, filterChips, filterRows, selectedRow } from "../lib/team-rows";
import { canSentence } from "../lib/team-permissions";
import { roleName } from "../lib/team-roles";
import { teamErrorMessage } from "../lib/error-message";
import { useTeamHistory, useTeamOverview } from "../api/use-team-queries";
import { useInviteDraftStore } from "../state/invite-draft-store";
import { useInviteCard } from "../state/use-invite-card";
import { useRefreshOnMutation } from "../state/use-refresh-on-mutation";
import { useTeamActions } from "../state/use-team-actions";
import { useTeamAccess } from "../state/use-team-access";
import type { TeamRow } from "../types";
import { UserDrawer } from "./drawer/user-drawer";
import { ArchiveHost } from "./dialogs/archive-host";
import { ConfirmDialog } from "./dialogs/confirm-dialog";
import { RemoveMemberDialog } from "./dialogs/remove-member-dialog";
import { SuspendDialog } from "./dialogs/suspend-dialog";
import { INVITE_PAGE_PATH } from "./invite-page/invite-page-path";
import { ChangesCard } from "./page/changes-card";
import { ManageEmpty, ManagePanel } from "./page/manage-panel";
import { PermissionsCard } from "./page/permissions-card";
import { ShopsCard } from "./page/shops-card";
import { TeamHero } from "./page/team-hero";
import { TeamInviteCard } from "./page/team-invite-card";
import { TeamTableCard } from "./page/team-table-card";

const PAGE = "text-compact -m-4 flex min-h-full min-w-0 flex-col gap-6 bg-social-page p-4 md:-m-6 md:px-8 md:pb-12 md:pt-7";

/** /agency/team: hero, invite card, team table with the Manage panel, roles matrix, shops today and recent changes. */
export function TeamPage() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const access = useTeamAccess();
  useRefreshOnMutation();

  const { data: seats } = useOrgSeats({ enabled: access.allowed });
  const { data: invites = [] } = usePendingInvites({ enabled: access.allowed });
  const overviewQuery = useTeamOverview({ enabled: access.allowed });
  const historyQuery = useTeamHistory({ enabled: access.isAdmin });
  const { data: homeworkers = [] } = useHomeworkers(false, { enabled: access.isAdmin });
  const actions = useTeamActions(access.members);
  const resend = useResendInvite();
  const revoke = useRevokeInvite();
  const fileInput = useRef<HTMLInputElement>(null);

  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [cancelRow, setCancelRow] = useState<TeamRow | null>(null);

  const invite = useInviteCard(access.validation, {
    onSent: (userId) => {
      setFilter("all");
      setQuery("");
      if (userId) setPickedId(userId);
    },
  });

  // "Now" moves on each time the overview is refetched, which keeps the seen lines current.
  const stamp = overviewQuery.dataUpdatedAt;
  const now = useMemo(() => new Date(), [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const shops = access.branchOptions;
  const rows = useMemo(
    () => buildRows({ members: access.members, invites, shops, overview: overviewQuery.data, now, scoped: !access.isAdmin }),
    [access.members, invites, shops, overviewQuery.data, now, access.isAdmin],
  );
  const shown = useMemo(() => filterRows(rows, filter, query), [rows, filter, query]);
  const chips = useMemo(() => filterChips(shops), [shops]);
  const selected = selectedRow(rows, shown, pickedId);
  const selectedMember = selected?.kind === "member" ? (access.members.find((m) => m.user.id === selected.id) ?? null) : null;
  const selectedHomeworker = selected ? (homeworkers.find((h) => h.owner.userId === selected.id) ?? null) : null;
  const colorIndex = useMemo(() => {
    const byId = new Map(rows.map((r, i) => [r.id, i]));
    return (id: string) => byId.get(id) ?? 0;
  }, [rows]);
  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of rows) out[r.roles[0]] = (out[r.roles[0]] ?? 0) + 1;
    return out;
  }, [rows]);

  const failures = [access.membersError, overviewQuery.error].filter((e) => e !== null && e !== undefined);
  if (failures.some(isNoOrganisation)) {
    return (
      <div className={PAGE} data-testid="team-page">
        <NoOrganisationCard page="page" testId="team-no-org" />
      </div>
    );
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = lockRowsToBranch(await readInviteFile(file, access.branchOptions), access.lockedBranchId);
      useInviteDraftStore.getState().setDraft({ rows: parsed, fileName: file.name });
      navigate(INVITE_PAGE_PATH);
    } catch (err) {
      toast({ title: "Couldn't read that file", description: teamErrorMessage(err, "Upload a .csv file."), variant: "destructive" });
    }
  };

  const doResend = (row: TeamRow) =>
    resend.mutate(row.id, {
      onSuccess: () => toast({ title: "Invite sent again", description: row.email }),
      onError: (err: unknown) => toast({ title: "Couldn't resend", description: requestErrorMessage(err, "Something went wrong"), variant: "destructive" }),
    });

  const doCancel = () => {
    if (!cancelRow) return;
    const row = cancelRow;
    revoke.mutate(row.id, {
      onSuccess: () => {
        toast({ title: "Invite cancelled", description: row.email });
        setCancelRow(null);
      },
      onError: (err: unknown) => {
        toast({ title: "Couldn't cancel the invite", description: requestErrorMessage(err, "Something went wrong"), variant: "destructive" });
        setCancelRow(null);
      },
    });
  };

  const change = actions.roleChangeMember;
  const nextRole = actions.roleChange?.role;
  const homeworkerCanArchive = !!selectedHomeworker && access.isAdmin && selected?.status !== "paused";

  return (
    <div className={PAGE} data-testid="team-page">
      <TeamHero
        rows={rows}
        overview={overviewQuery.data}
        seats={seats}
        loading={access.membersLoading}
        inviteOpen={invite.open}
        onToggleInvite={invite.toggle}
        onUpload={() => fileInput.current?.click()}
        uploadDisabled={access.branchOptions.length === 0}
        now={now}
      />
      <input
        ref={fileInput}
        type="file"
        hidden
        accept=".csv,.tsv,.txt,text/csv"
        aria-label="Upload a spreadsheet of people"
        data-testid="team-upload"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void onFile(file);
        }}
      />

      {invite.open && (
        <TeamInviteCard invite={invite} branches={access.branchOptions} lockedBranchId={access.lockedBranchId} onMore={() => navigate(INVITE_PAGE_PATH)} />
      )}

      <div className="flex flex-wrap items-start gap-[22px]">
        <TeamTableCard
          rows={shown}
          total={rows.length}
          colorIndex={colorIndex}
          chips={chips}
          filter={filter}
          onFilter={setFilter}
          query={query}
          onQuery={setQuery}
          selectedId={selected?.id ?? null}
          onSelect={setPickedId}
          loading={access.membersLoading}
          errorMessage={access.membersError ? requestErrorMessage(access.membersError, "Couldn't load the team. Please try again in a moment.") : null}
        />
        {!selected && <ManageEmpty />}
        {selected && (
          <ManagePanel
            key={selected.id}
            row={selected}
            index={colorIndex(selected.id)}
            member={selectedMember}
            shops={shops}
            isAdmin={access.isAdmin}
            currentUserId={access.currentUserId}
            homeworker={selectedHomeworker}
            canArchive={homeworkerCanArchive}
            busy={actions.busy || resend.isPending || revoke.isPending}
            onPause={actions.openSuspend}
            onRestore={actions.reactivate}
            onEditDetails={(m) => actions.openDrawer(m, "details")}
            onRemove={actions.openRemove}
            onArchive={actions.openArchive}
            onResend={doResend}
            onCancelInvite={setCancelRow}
          />
        )}
      </div>

      <PermissionsCard counts={counts} />

      <div className="flex flex-wrap items-start gap-[22px]">
        <ShopsCard
          overview={overviewQuery.data}
          loading={overviewQuery.isLoading}
          errorMessage={overviewQuery.error ? requestErrorMessage(overviewQuery.error, "Couldn't load today's cover.") : null}
        />
        {access.isAdmin && <ChangesCard data={historyQuery.data} isError={historyQuery.isError} error={historyQuery.error} />}
      </div>

      <UserDrawer
        member={actions.drawerMember}
        tab={actions.drawer?.tab ?? "details"}
        onTab={actions.setDrawerTab}
        onClose={actions.closeDrawer}
        isAdmin={access.isAdmin}
        currentUserId={access.currentUserId}
        onRoleChange={actions.requestRoleChange}
        onSuspend={actions.openSuspend}
        onReactivate={(m) => {
          actions.reactivate(m);
          actions.closeDrawer();
        }}
        onRemove={actions.openRemove}
      />
      <SuspendDialog member={actions.suspendMember} onClose={actions.closeSuspend} />
      <RemoveMemberDialog
        member={actions.removeMember}
        members={access.members}
        onClose={actions.closeRemove}
        onSuspendInstead={actions.openSuspend}
      />
      {actions.archiveUserId && <ArchiveHost userId={actions.archiveUserId} onClose={actions.closeArchive} />}
      <ConfirmDialog
        open={!!change && !!nextRole}
        title={change && nextRole ? `Change ${change.user.name} to ${roleName(nextRole)}?` : "Change role?"}
        confirmLabel="Change role"
        pending={actions.rolePending}
        onConfirm={actions.confirmRoleChange}
        onClose={actions.cancelRoleChange}
        icon={<Users className="h-5 w-5" />}
        testId="role-change-dialog"
      >
        {nextRole === "referral_agent"
          ? "They will only use the referral hub."
          : `Access follows the role, so they will be able to: ${canSentence([nextRole])}.`}{" "}
        The change applies straight away.
      </ConfirmDialog>
      <ConfirmDialog
        open={!!cancelRow}
        title={cancelRow ? `Cancel the invite to ${cancelRow.name}?` : "Cancel invite?"}
        confirmLabel="Cancel invite"
        tone="red"
        pending={revoke.isPending}
        onConfirm={doCancel}
        onClose={() => setCancelRow(null)}
        testId="cancel-invite-dialog"
      >
        They won&apos;t be able to use the link in their email any more. You can invite them again later.
      </ConfirmDialog>
    </div>
  );
}
