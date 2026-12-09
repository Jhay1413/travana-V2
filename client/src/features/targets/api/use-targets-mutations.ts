import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { forwardsKeys } from "@/features/forwards";
import { targetsYearApi } from "./targets.api";
import { targetsGridKeys, targetsYearKeys } from "./use-targets-queries";
import type { AllocationInput, GridRow, MonthsInput, SaveGridRowInput, TargetsGrid, TargetsYear } from "../types";

/** Refresh every Targets view, the older per-month queries and the dashboard tiles that read them. */
function refreshTargets(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["targets"] });
  qc.invalidateQueries({ queryKey: ["agent-stats"] });
  qc.invalidateQueries({ queryKey: forwardsKeys.all });
}

export function useSaveMyTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MonthsInput) => targetsYearApi.saveMine(input),
    onSuccess: () => refreshTargets(qc),
  });
}

/** Saves business, shop and agent months in one request; the response is the fresh year. */
export function useSaveAllocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AllocationInput) => targetsYearApi.saveAllocation(input),
    onSuccess: (fresh: TargetsYear, input) => {
      qc.setQueryData(targetsYearKeys.year(input.year), fresh);
      refreshTargets(qc);
    },
  });
}

/** Puts a homeworker's profit target for one year back to their own figure, then refreshes every Targets view. */
export function useRevertHomeworkerOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { userId: string; year: number }) => targetsYearApi.revertHomeworkerOverride(vars.userId, vars.year),
    // The revert is saved; wait for the grid to reload so the caller reads the fresh row. If the reload
    // fails the mutation errors, so the screen never claims the editor is current when it is stale.
    onSuccess: async (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["agent-stats"] });
      qc.invalidateQueries({ queryKey: ["targets"], predicate: (q) => !(q.queryKey[1] === "grid" && q.queryKey[2] === vars.year) });
      try {
        await qc.refetchQueries({ queryKey: targetsGridKeys.grid(vars.year) }, { throwOnError: true });
      } catch {
        throw new Error("Their figure was put back, but this page could not reload. Refresh the page to see it.");
      }
    },
  });
}

/** "Back to automatic" for a shop agent: clears their set-by-hand marks for a year, then reloads the grid (an error if it cannot). */
export function useClearHandSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { userId: string; branchId: string; year: number }) => targetsYearApi.clearHandSet(vars.userId, vars.branchId, vars.year),
    onSuccess: async (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["targets"], predicate: (q) => !(q.queryKey[1] === "grid" && q.queryKey[2] === vars.year) });
      try {
        await qc.refetchQueries({ queryKey: targetsGridKeys.grid(vars.year) }, { throwOnError: true });
      } catch {
        throw new Error("Back to automatic was saved, but this page could not reload. Refresh the page to see it.");
      }
    },
  });
}

/** Saves one grid row for one measure and year, then refreshes every Targets view and the change history. */
export function useSaveGridRow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveGridRowInput) => targetsYearApi.saveGridRow(input),
    onSuccess: (row: GridRow, input) => {
      qc.setQueryData<TargetsGrid>(targetsGridKeys.grid(input.year), (old) =>
        old ? { ...old, rows: old.rows.map((r) => (r.key === row.key ? row : r)) } : old,
      );
      refreshTargets(qc);
    },
  });
}
