import { useCallback, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { organizationKeys } from "@/features/organization/api/use-organization-queries";
import { inviteKeys } from "@/features/invite/api/use-invite-queries";
import { teamKeys } from "../api/use-team-queries";

/** Mutations that belong to this page carry this first mutationKey part (see the team, invite, organization and homeworker hooks). */
export const TEAM_MUTATION_KEY = "team";

// While a multi-step Save runs, per-step refreshes are held back and one refresh happens at the end.
let holds = 0;

/** Refetch roster, invites, overview and change log in one go. */
export function useTeamRefresh() {
  const qc = useQueryClient();
  const refresh = useCallback(
    () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: organizationKeys.members() }),
        qc.invalidateQueries({ queryKey: inviteKeys.pending() }),
        qc.invalidateQueries({ queryKey: teamKeys.overview() }),
        qc.invalidateQueries({ queryKey: [...teamKeys.all, "history"] }),
      ]),
    [qc],
  );

  /** Runs `work` with per-mutation refreshes paused, then refreshes once and waits for it. */
  const runBatch = useCallback(
    async (work: () => Promise<void>) => {
      holds++;
      try {
        await work();
      } finally {
        holds--;
        await refresh();
      }
    },
    [refresh],
  );

  return { refresh, runBatch };
}

/**
 * Refetch after a successful mutation that belongs to the Teams page (role, shops, suspend, remove, profile,
 * invite, resend, revoke, homeworker). Other mutations in the app are ignored.
 */
export function useRefreshOnMutation() {
  const qc = useQueryClient();
  const { refresh } = useTeamRefresh();
  useEffect(() => {
    return qc.getMutationCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      if (event.mutation.options.mutationKey?.[0] !== TEAM_MUTATION_KEY || holds > 0) return;
      void refresh();
    });
  }, [qc, refresh]);
}
