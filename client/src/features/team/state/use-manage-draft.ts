import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import type { OrgMember } from "@/features/organization/api/organization.api";
import {
  useAssignMemberBranch,
  useUnassignMemberBranch,
  useUpdateMemberRole,
} from "@/features/organization/api/use-organization-mutations";
import { homeworkerKeys, useUpdateHomeworker, validateProfitShare, type HomeworkerListItem } from "@/features/homeworkers";
import {
  buildPlan,
  describeStep,
  effectiveState,
  normaliseShare,
  runPlan,
  violatesShopRule,
  type PanelDraft,
  type PanelState,
  type PlanResult,
  type SaveStep,
} from "../lib/pending-changes";
import { useTeamRefresh } from "./use-refresh-on-mutation";
import type { ShopRef } from "../lib/team-rows";
import type { TeamRow } from "../types";

export const LAST_SHOP_HINT = "Everyone except an owner works from at least one shop.";

interface Args {
  row: TeamRow;
  member: OrgMember | null;
  shops: ShopRef[];
  isAdmin: boolean;
  currentUserId: string | null;
  /** The homeworker's branch record (admins only); gives the branch id and current share. */
  homeworker: HomeworkerListItem | null;
}

/**
 * Pending role / shops / commission-share edits for the person in the Manage panel, and the Save that applies
 * them one endpoint at a time. Mount it keyed by user id so a new selection starts clean.
 */
export function useManageDraft({ row, member, shops, isAdmin, currentUserId, homeworker }: Args) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const updateRole = useUpdateMemberRole();
  const assign = useAssignMemberBranch();
  const unassign = useUnassignMemberBranch();
  const updateShare = useUpdateHomeworker();
  const { runBatch } = useTeamRefresh();

  const [draft, setDraft] = useState<PanelDraft>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [shopHint, setShopHint] = useState("");
  const [confirm, setConfirm] = useState(false);

  const isMember = row.kind === "member" && !!member;
  const self = !!currentUserId && row.id === currentUserId;
  const suspended = row.status === "paused";
  const isHomeworker = row.homeworker;

  const rights = useMemo(
    () => ({
      role: isMember && isAdmin && !self && !isHomeworker && !suspended,
      shops: isMember && isAdmin && !isHomeworker && !suspended,
      share: isMember && isAdmin && isHomeworker && !!homeworker,
    }),
    [isMember, isAdmin, self, isHomeworker, suspended, homeworker],
  );

  const baseline: PanelState = useMemo(
    () => ({
      role: member?.user.orgRole ?? row.roles[0] ?? "agent",
      shopIds: row.shopIds,
      share: normaliseShare(homeworker?.profitSharePercent),
    }),
    [member, row.roles, row.shopIds, homeworker],
  );
  const effective = useMemo(() => effectiveState(baseline, draft), [baseline, draft]);

  const shopName = useCallback((id: string) => shops.find((s) => s.id === id)?.name ?? "that shop", [shops]);
  const plan = useMemo(() => buildPlan(baseline, effective, rights, shopName), [baseline, effective, rights, shopName]);
  const shopRuleBroken = violatesShopRule(effective, rights);
  const shareError = rights.share ? validateProfitShare(effective.share) : null;

  const touch = useCallback(() => {
    setSaved(false);
    setError("");
  }, []);

  const setRole = (role: string) => {
    if (!rights.role) return;
    touch();
    setDraft((d) => ({ ...d, role }));
  };

  const toggleShop = (id: string) => {
    if (!rights.shops) return;
    touch();
    setShopHint("");
    const has = effective.shopIds.includes(id);
    if (has && effective.shopIds.length === 1 && effective.role !== "org_admin") {
      setShopHint(LAST_SHOP_HINT);
      return;
    }
    setDraft((d) => ({ ...d, shopIds: has ? effective.shopIds.filter((x) => x !== id) : [...effective.shopIds, id] }));
  };

  const setShare = (value: string) => {
    if (!rights.share) return;
    touch();
    setDraft((d) => ({ ...d, share: value }));
  };

  const exec = useCallback(
    (step: SaveStep): Promise<unknown> => {
      switch (step.kind) {
        case "role":
          return updateRole.mutateAsync({ userId: row.id, orgRole: step.role });
        case "shop-add":
          return assign.mutateAsync({ userId: row.id, branchId: step.branchId });
        case "shop-remove":
          return unassign.mutateAsync({ userId: row.id, branchId: step.branchId });
        case "share":
          if (!homeworker) return Promise.reject(new Error("No homeworker branch to update"));
          return updateShare.mutateAsync({ branchId: homeworker.branchId, payload: { profitSharePercent: step.value } });
      }
    },
    [row.id, homeworker, updateRole, assign, unassign, updateShare],
  );

  const run = useCallback(async () => {
    setConfirm(false);
    setSaving(true);
    setSaved(false);
    setError("");
    let result: PlanResult = { completed: [], failed: null, remaining: [] };
    // One refresh when the whole plan has finished, not one per step; wait for it so finished steps stop showing as pending.
    await runBatch(async () => {
      result = await runPlan(plan, exec);
      await qc.invalidateQueries({ queryKey: homeworkerKeys.all });
    });
    if (result.failed) {
      const why = requestErrorMessage(result.failed.error, "Something went wrong");
      const left = result.remaining.length;
      setError(
        `Couldn't finish ${describeStep(result.failed.step)}: ${why}.` +
          (left > 0 ? ` ${left === 1 ? "1 change is" : `${left} changes are`} still waiting.` : "") +
          (result.completed.length > 0 ? ` ${result.completed.length === 1 ? "1 change was" : `${result.completed.length} changes were`} saved.` : ""),
      );
      toast({ title: `Couldn't finish ${describeStep(result.failed.step)}`, description: why, variant: "destructive" });
    } else {
      setDraft({});
      setSaved(true);
      toast({ title: "Saved", description: row.name });
    }
    setSaving(false);
  }, [plan, exec, qc, toast, row.name, runBatch]);

  const requestSave = useCallback(() => {
    if (plan.length === 0 || saving) return;
    if (plan.some((s) => s.kind === "role")) setConfirm(true);
    else void run();
  }, [plan, saving, run]);

  return {
    baseline,
    effective,
    rights,
    plan,
    dirty: plan.length > 0,
    shareError,
    saving,
    saved,
    error,
    shopHint: shopRuleBroken ? LAST_SHOP_HINT : shopHint,
    confirm,
    canSave: plan.length > 0 && !saving && !shareError,
    setRole,
    toggleShop,
    setShare,
    requestSave,
    confirmSave: () => void run(),
    cancelConfirm: () => setConfirm(false),
  };
}

export type ManageDraft = ReturnType<typeof useManageDraft>;
