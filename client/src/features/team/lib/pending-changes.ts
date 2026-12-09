/**
 * Pending edits in the Manage panel. The draft holds only what the person touched; the effective state is the
 * baseline from the server with the draft on top, so after a partial save and a refetch the steps already done
 * simply stop showing as changes and the rest stay pending.
 */
import { roleName } from "./team-roles";

export interface PanelState {
  role: string;
  /** Shop branch ids this person works from. */
  shopIds: string[];
  /** Homeworker commission share as typed ("60", "62.5"); "" when there is none. */
  share: string;
}

export type PanelDraft = Partial<PanelState>;

export type SaveStep =
  | { kind: "role"; role: string }
  | { kind: "shop-add"; branchId: string; name: string }
  | { kind: "shop-remove"; branchId: string; name: string }
  | { kind: "share"; value: string };

export interface PlanRights {
  role: boolean;
  shops: boolean;
  share: boolean;
}

export function effectiveState(baseline: PanelState, draft: PanelDraft): PanelState {
  return {
    role: draft.role ?? baseline.role,
    shopIds: draft.shopIds ?? baseline.shopIds,
    share: draft.share ?? baseline.share,
  };
}

/** "60.00" to "60", null to "". */
export function normaliseShare(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : String(value);
}

export function shareChanged(before: string, after: string): boolean {
  const a = before.trim();
  const b = after.trim();
  if (a === b) return false;
  const na = Number(a);
  const nb = Number(b);
  if (a !== "" && b !== "" && Number.isFinite(na) && Number.isFinite(nb)) return na !== nb;
  return true;
}

/** A non-owner must work from at least one shop; owners may have none. Only checked where shops can be edited. */
export function violatesShopRule(effective: PanelState, rights: PlanRights): boolean {
  return rights.shops && effective.role !== "org_admin" && effective.shopIds.length === 0;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * The ordered steps that turn the baseline into the effective state: role first, then shops added before any
 * are removed (so nobody is left with no shop part-way), then the commission share. Empty when nothing changed
 * or the person may not make those edits, or the end result would leave a non-owner with no shop.
 */
export function buildPlan(
  baseline: PanelState,
  effective: PanelState,
  rights: PlanRights,
  shopName: (branchId: string) => string,
): SaveStep[] {
  // Never plan a result that leaves a non-owner with no shop, however the draft got there.
  if (violatesShopRule(effective, rights)) return [];
  const steps: SaveStep[] = [];
  if (rights.role && effective.role !== baseline.role) steps.push({ kind: "role", role: effective.role });
  if (rights.shops && !sameSet(baseline.shopIds, effective.shopIds)) {
    for (const id of effective.shopIds) {
      if (!baseline.shopIds.includes(id)) steps.push({ kind: "shop-add", branchId: id, name: shopName(id) });
    }
    for (const id of baseline.shopIds) {
      if (!effective.shopIds.includes(id)) steps.push({ kind: "shop-remove", branchId: id, name: shopName(id) });
    }
  }
  if (rights.share && shareChanged(baseline.share, effective.share)) steps.push({ kind: "share", value: effective.share.trim() });
  return steps;
}

/** Short words for the inline error: which step failed. */
export function describeStep(step: SaveStep): string {
  switch (step.kind) {
    case "role":
      return `changing the role to ${roleName(step.role)}`;
    case "shop-add":
      return `adding them to ${step.name}`;
    case "shop-remove":
      return `removing them from ${step.name}`;
    case "share":
      return "saving the commission share";
  }
}

export interface PlanResult {
  completed: SaveStep[];
  failed: { step: SaveStep; error: unknown } | null;
  /** Steps that were never tried because an earlier one failed. */
  remaining: SaveStep[];
}

/** Runs the steps one after another and stops at the first failure. */
export async function runPlan(steps: SaveStep[], exec: (step: SaveStep) => Promise<unknown>): Promise<PlanResult> {
  const completed: SaveStep[] = [];
  for (let i = 0; i < steps.length; i++) {
    try {
      await exec(steps[i]);
      completed.push(steps[i]);
    } catch (error) {
      return { completed, failed: { step: steps[i], error }, remaining: steps.slice(i + 1) };
    }
  }
  return { completed, failed: null, remaining: [] };
}

/** True when the draft would change anything from the baseline. */
export function hasPendingChanges(steps: SaveStep[]): boolean {
  return steps.length > 0;
}
