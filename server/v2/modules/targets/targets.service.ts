import * as targetsRepository from "./targets.repository";
import { AppError } from "../../utils/error-handler";
import { holdsHomeworkerRole, type Scope } from "../../utils/scope";
import { organizationAuditService, type OrgAuditAction } from "../organization/organization-audit.service";
import type { RequestActor } from "../../utils/request-actor";
import { ukYearMonth, ukStartOfYear, ukStartOfNextYear } from "../../utils/london-dates";
import { toUkWallClock } from "../../utils/uk-time";
import { deriveBookingsTarget } from "@shared/targets-bookings";
import { MONTH_NAMES as SPLIT_MONTH_NAMES, NO_SELLERS_MESSAGE, refusalMessage, splitMonth, type SplitSeller } from "@shared/targets-split";
import { averageWindow, summariseAverage, DEFAULT_STRETCH_PERCENT } from "./targets.math";
import type {
  AverageBasisRow,
  ClearHandSetInput,
  GridBookingsMetric,
  ShopTargetInput,
  AgentTargetInput,
  TargetsOverview,
  MonthTargetSummary,
  TargetsYear,
  YearAgentRow,
  YearHomeworkerRow,
  YearBranchRow,
  YearCanEdit,
  AgentTargetRowData,
  AgentTargetRowWrite,
  ActualRow,
  BranchRecord,
  AllocationInput,
  MonthsInput,
  OverrideInput,
  MonthAmounts,
  TargetsGrid,
  GridRow,
  GridMetric,
  GridOverride,
  GridRowInput,
  TargetRowKind,
  TargetMetric,
  TargetHistory,
  TargetHistoryItem,
  TargetHistoryKind,
} from "./targets.types";

/** Targets pages count results without LOST bookings; other callers of the actuals queries do not. */
const TARGETS_ACTUALS = { excludeLost: true } as const;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

async function audit(
  actor: RequestActor | undefined,
  action: OrgAuditAction,
  orgId: string,
  metadata: Record<string, unknown>,
  targetUserId?: string,
): Promise<void> {
  if (!actor) return;
  await organizationAuditService.record({ actor, action, orgId, targetUserId, metadata });
}

/**
 * Resolve which branch the request operates on.
 *
 * - branch_manager / agent / homeworker: always their own branch (scope.branchId).
 *   `override` is ignored.
 * - org_admin: defaults to scope.branchId if set, otherwise must pass `override`.
 *   The override branch must belong to their org.
 * - platform_admin: must pass `override` (no implicit branch).
 *
 * Returns the resolved branchId or throws AppError(400) if unresolved.
 */
async function resolveBranchId(scope: Scope, override?: string): Promise<string> {
  if (scope.orgRole === "platform_admin") {
    if (!override) throw new AppError("branchId is required for platform_admin", 400);
    return override;
  }

  if (scope.branchId && (!override || override === scope.branchId)) {
    return scope.branchId;
  }

  if (scope.orgRole === "org_admin" && override) {
    const ok = await targetsRepository.branchBelongsToOrg(override, scope.orgId);
    if (!ok) throw new AppError("Branch not found", 404);
    return override;
  }

  // Branch users cannot operate on a branch other than their own.
  if (override && scope.branchId && override !== scope.branchId) {
    throw new AppError("Branch not found", 404);
  }

  throw new AppError("Branch context required", 400);
}

interface BranchContext {
  branchId: string;
  isHomeworker: boolean;
  ownerUserId: string | null;
  /** Homeworker branch with a recorded owner. The legacy shared branch (no owner) is not owner-scoped. */
  ownerScoped: boolean;
}

// Homeworker branches carry only the owner's agent target, never a shop target.
async function resolveBranch(scope: Scope, override?: string): Promise<BranchContext> {
  const branchId = await resolveBranchId(scope, override);
  const info = await targetsRepository.getBranchInfo(branchId);
  return {
    branchId,
    isHomeworker: info?.branchType === "homeworker",
    ownerUserId: info?.ownerUserId ?? null,
    ownerScoped: info?.branchType === "homeworker" && !!info.ownerUserId,
  };
}

async function assertAgentInBranch(userId: string, branchId: string) {
  const ok = await targetsRepository.userBelongsToBranch(userId, branchId);
  if (!ok) throw new AppError("Agent not found in this branch", 404);
}

// Agents and homeworkers may only read their own per-agent targets.
function isSelfOnlyRole(scope: Scope): boolean {
  return scope.orgRole === "agent" || holdsHomeworkerRole(scope);
}

function validateMonth(month: number) {
  if (month < 1 || month > 12) throw new AppError(`Invalid month: ${month}. Must be between 1 and 12.`, 400);
}
function validateYear(year: number) {
  if (year < 2000 || year > 2100) throw new AppError(`Invalid year: ${year}. Must be between 2000 and 2100.`, 400);
}
function validateAmount(amount: string) {
  const n = parseFloat(amount);
  if (isNaN(n) || n < 0) throw new AppError(`Invalid target amount: ${amount}. Must be a positive number.`, 400);
}

export async function getAllShopTargets(scope: Scope, branchOverride?: string) {
  const branch = await resolveBranch(scope, branchOverride);
  if (branch.isHomeworker) return [];
  return targetsRepository.getAllShopTargets(branch.branchId);
}

export async function upsertShopTargets(
  scope: Scope,
  targets: ShopTargetInput[],
  branchOverride?: string,
  actor?: RequestActor,
) {
  const branch = await resolveBranch(scope, branchOverride);
  if (branch.isHomeworker) throw new AppError("Homeworker branches do not have shop targets", 400);
  for (const t of targets) {
    validateMonth(t.month);
    validateYear(t.year);
    validateAmount(t.targetAmount);
  }
  // A shop figure is shared between the shop's sellers (same rules and refusals as the grid); only the months sent are touched.
  const sellers = await sellersOf(scope.orgId, branch.branchId);
  if (sellers.length === 0) throw new AppError(NO_SELLERS_MESSAGE, 400);
  const actorId = actor?.userId ?? scope.userId ?? null;
  const years = Array.from(new Set(targets.map((t) => t.year))).sort((a, b) => a - b);
  await targetsRepository.withTransaction(async (tx) => {
    await targetsRepository.lockBranchForUpdate(tx, branch.branchId);
    for (const year of years) {
      const typed = zeroMonths();
      const only = new Set<number>();
      for (const t of targets.filter((x) => x.year === year)) {
        typed[t.month - 1] = Math.round(parseFloat(t.targetAmount));
        only.add(t.month);
      }
      await shareShopTarget(tx, branch.branchId, year, typed, only, sellers, actorId);
    }
  });
  await audit(actor, "targets.shop.set", scope.orgId, { branchId: branch.branchId, months: targets.length, sellers: sellers.length });
  const stored = await targetsRepository.getAllShopTargets(branch.branchId);
  return stored.filter((r) => targets.some((t) => t.year === r.year && t.month === r.month));
}

export async function getAllAgentTargets(scope: Scope, branchOverride?: string) {
  const branch = await resolveBranch(scope, branchOverride);
  if (isSelfOnlyRole(scope)) {
    if (!scope.userId) throw new AppError("Forbidden", 403);
    return targetsRepository.getAgentTargetsByUserId(branch.branchId, scope.userId);
  }
  if (branch.ownerScoped && branch.ownerUserId) {
    return targetsRepository.getAgentTargetsByUserId(branch.branchId, branch.ownerUserId);
  }
  return targetsRepository.getAllAgentTargets(branch.branchId);
}

export async function getAgentTargetsByUserId(scope: Scope, userId: string, branchOverride?: string) {
  if (isSelfOnlyRole(scope) && userId !== scope.userId) {
    throw new AppError("You can only view your own targets", 403);
  }
  const branchId = await resolveBranchId(scope, branchOverride);
  await assertAgentInBranch(userId, branchId);
  return targetsRepository.getAgentTargetsByUserId(branchId, userId);
}

export async function upsertAgentTargets(
  scope: Scope,
  targets: AgentTargetInput[],
  branchOverride?: string,
  actor?: RequestActor,
) {
  const branch = await resolveBranch(scope, branchOverride);
  const branchId = branch.branchId;

  const uniqueUserIds = new Set<string>();
  for (const t of targets) {
    if (!t.userId) throw new AppError("User ID is required for agent targets.", 400);
    if (branch.ownerScoped && t.userId !== branch.ownerUserId) {
      throw new AppError("Homeworker branches only carry the owner's target", 400);
    }
    validateMonth(t.month);
    validateYear(t.year);
    validateAmount(t.targetAmount);
    uniqueUserIds.add(t.userId);
  }

  const userIdList = Array.from(uniqueUserIds);
  const validMembers = await targetsRepository.getActiveBranchMemberIds(branchId, userIdList);
  for (const userId of userIdList) {
    if (!validMembers.has(userId)) throw new AppError("Agent not found in this branch", 404);
  }

  if (branch.ownerScoped && branch.ownerUserId) {
    // A homeworker branch target set here is an admin override: route it through the same
    // bookkeeping (source 'admin', self_amount kept, updated_by) so it never looks like the owner's own figure.
    const ownerId = branch.ownerUserId;
    const actorId = actor?.userId ?? scope.userId ?? null;
    await targetsRepository.withTransaction(async (tx) => {
      const years = Array.from(new Set(targets.map((t) => t.year)));
      for (const year of years) {
        const existing = await targetsRepository.getAgentTargetRowsForYear([branchId], year, ownerId, tx, true);
        const entries = targets
          .filter((t) => t.year === year)
          .map((t) => ({ month: t.month, value: Math.round(parseFloat(t.targetAmount)) }));
        await targetsRepository.upsertAgentTargetRows(
          tx,
          applyOverride(branchId, ownerId, actorId, year, entries, null, existing),
        );
      }
    });
    await audit(actor, "targets.homeworker.override", scope.orgId, { branchId, months: targets.length }, ownerId);
    return targetsRepository.getAgentTargetsByUserId(branchId, ownerId);
  }

  // Shop agents: changed months are set by hand and the shop follows in the same transaction (an admin), or must still
  // balance with the shop's target (a branch manager) — exactly like the grid and the allocation save.
  const actorId = actor?.userId ?? scope.userId ?? null;
  const years = Array.from(new Set(targets.map((t) => t.year))).sort((a, b) => a - b);
  await targetsRepository.withTransaction(async (tx) => {
    await targetsRepository.lockBranchForUpdate(tx, branchId);
    for (const year of years) {
      const existing = await targetsRepository.getAgentTargetRowsForYear([branchId], year, undefined, tx);
      const touched = new Set<number>();
      for (const userId of userIdList) {
        const entries = targets
          .filter((t) => t.year === year && t.userId === userId)
          .map((t) => ({ month: t.month, value: Math.round(parseFloat(t.targetAmount)) }));
        const writes = agentEntryWrites(branchId, userId, year, entries, existing, actorId);
        writes.forEach((w) => touched.add(w.month));
        await targetsRepository.upsertAgentTargetRows(tx, writes);
      }
      if (touched.size === 0) continue;
      if (isAdminRole(scope)) await syncShopTarget(tx, branchId, year, touched);
      else await assertShopBalanced(tx, branchId, year, touched);
    }
  });
  await audit(actor, "targets.agent.set", scope.orgId, { branchId, userIds: userIdList, months: targets.length });
  const stored = await targetsRepository.getAllAgentTargets(branchId);
  return stored.filter((r) => targets.some((t) => t.userId === r.userId && t.year === r.year && t.month === r.month));
}

export async function getAllAgents(scope: Scope, branchOverride?: string) {
  const branch = await resolveBranch(scope, branchOverride);
  const allAgents = await targetsRepository.getAllAgents(branch.branchId);
  const agents = branch.ownerScoped ? allAgents.filter((a) => a.id === branch.ownerUserId) : allAgents;
  return isSelfOnlyRole(scope) ? agents.filter((a) => a.id === scope.userId) : agents;
}

export async function getTargetsOverview(scope: Scope, branchOverride?: string): Promise<TargetsOverview> {
  const branch = await resolveBranch(scope, branchOverride);
  const branchId = branch.branchId;

  // London calendar, not the server-local clock.
  const { year: currentYear, month: currentMonth } = ukYearMonth(new Date());

  let endYear = currentYear;
  let endMonth = currentMonth + 23;

  if (endMonth > 12) {
    endYear += Math.floor(endMonth / 12);
    endMonth = endMonth % 12;
    if (endMonth === 0) {
      endMonth = 12;
      endYear -= 1;
    }
  }

  // Fetch from January of the current year (not the current month) so the
  // client's calendar-year overview can show figures for months already past.
  const [fetchedShopTargets, fetchedAgentTargets, fetchedAgents, fetchedSummary] = await Promise.all([
    branch.isHomeworker
      ? Promise.resolve([])
      : targetsRepository.getShopTargetsByDateRange(branchId, currentYear, 1, endYear, endMonth),
    targetsRepository.getAgentTargetsByDateRange(branchId, currentYear, 1, endYear, endMonth),
    targetsRepository.getAllAgents(branchId),
    targetsRepository.getTargetSummaryByDateRange(branchId, currentYear, 1, endYear, endMonth, !branch.isHomeworker),
  ]);

  // A homeworker branch has no shop target and only its owner as an agent.
  const shopTargets = branch.isHomeworker ? [] : fetchedShopTargets;
  const summaryData = branch.isHomeworker ? { ...fetchedSummary, shopTargets: [] } : fetchedSummary;
  const allAgentTargets = branch.ownerScoped
    ? fetchedAgentTargets.filter((t) => t.userId === branch.ownerUserId)
    : fetchedAgentTargets;
  const allAgents = branch.ownerScoped ? fetchedAgents.filter((a) => a.id === branch.ownerUserId) : fetchedAgents;

  const selfOnly = isSelfOnlyRole(scope);
  const agentTargets = selfOnly ? allAgentTargets.filter((t) => t.userId === scope.userId) : allAgentTargets;
  const agents = selfOnly ? allAgents.filter((a) => a.id === scope.userId) : allAgents;

  const summary: MonthTargetSummary[] = [];

  const agentSumMap = new Map<string, string>();
  if (selfOnly || branch.ownerScoped) {
    // Org-wide per-month totals would leak colleagues' targets; sum only the caller's own.
    for (const t of agentTargets) {
      const key = `${t.year}-${t.month}`;
      agentSumMap.set(key, (parseFloat(agentSumMap.get(key) ?? "0") + parseFloat(t.targetAmount)).toFixed(2));
    }
  } else {
    for (const sum of summaryData.agentTargetSums) {
      const key = `${sum.year}-${sum.month}`;
      agentSumMap.set(key, sum.total);
    }
  }

  const shopTargetMap = new Map<string, string>();
  for (const target of summaryData.shopTargets) {
    const key = `${target.year}-${target.month}`;
    shopTargetMap.set(key, target.targetAmount);
  }

  // The summary is calendar-anchored: it starts at January of the current year
  // (so the client's year overview can show months already past) and runs
  // through the end of the 24-month fetch window.
  const totalMonths = (endYear - currentYear) * 12 + endMonth;
  for (let i = 0; i < totalMonths; i++) {
    const year = currentYear + Math.floor(i / 12);
    const month = (i % 12) + 1;

    const key = `${year}-${month}`;
    const shopTarget = shopTargetMap.get(key) || "0.00";
    const totalAgentTargets = agentSumMap.get(key) || "0.00";

    const shopAmount = parseFloat(shopTarget);
    const agentAmount = parseFloat(totalAgentTargets);
    const diff = agentAmount - shopAmount;

    summary.push({
      year,
      month,
      monthName: MONTH_NAMES[month - 1],
      shopTarget,
      totalAgentTargets,
      difference: diff.toFixed(2),
      // Exact whole pounds: any difference at all is over/under.
      status: Math.round(diff) === 0 ? "balanced" : diff > 0 ? "over" : "under",
    });
  }

  return {
    branchId,
    shopTargets,
    agentTargets,
    agents,
    summary,
  };
}

// ─── Year view and redesign writes ───────────────────────────────────────

const MONTHS_IN_YEAR = 12;

function zeroMonths(): MonthAmounts {
  return new Array<number>(MONTHS_IN_YEAR).fill(0);
}

function wholePounds(value: string | number): number {
  return Math.round(Number(value));
}

function isAdminRole(scope: Scope): boolean {
  return scope.orgRole === "org_admin" || scope.orgRole === "platform_admin";
}

// A platform_admin has no home organisation; they must be acting inside one.
function requireOrgId(scope: Scope): string {
  if (!scope.orgId) throw new AppError("Organisation context required", 400);
  return scope.orgId;
}

/**
 * Elapsed share of the year and the "current" month, both on the London calendar.
 * Past year: elapsed 1, currentMonth 12. Future year: elapsed 0, currentMonth 0.
 */
export function yearProgress(year: number, now: Date): { elapsed: number; currentMonth: number } {
  const { year: nowYear, month: nowMonth } = ukYearMonth(now);
  if (year < nowYear) return { elapsed: 1, currentMonth: MONTHS_IN_YEAR };
  if (year > nowYear) return { elapsed: 0, currentMonth: 0 };
  const start = ukStartOfYear(now).getTime();
  const end = ukStartOfNextYear(now).getTime();
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
  return { elapsed, currentMonth: nowMonth };
}

function monthsFromRows(rows: { month: number; amount: string }[]): MonthAmounts {
  const months = zeroMonths();
  for (const r of rows) {
    if (r.month >= 1 && r.month <= MONTHS_IN_YEAR) months[r.month - 1] = wholePounds(r.amount);
  }
  return months;
}

function actualMonths(rows: ActualRow[]): MonthAmounts {
  const months = zeroMonths();
  for (const r of rows) {
    if (r.month >= 1 && r.month <= MONTHS_IN_YEAR) months[r.month - 1] += r.amount;
  }
  return months.map((m) => Math.round(m));
}

/**
 * Legacy homeworker rows (default source 'admin', never written by the new flows so updated_by is null)
 * are the homeworker's OWN figure: read them as source 'self' with self_amount = target_amount.
 * Only used for rows on homeworker branches.
 */
function normalizeHomeworkerRow(r: AgentTargetRowData): AgentTargetRowData {
  if (r.source === "admin" && r.updatedBy === null) {
    return { ...r, source: "self", selfAmount: r.selfAmount ?? r.targetAmount };
  }
  return r;
}

function isBetterNote(candidate: AgentTargetRowData, current: AgentTargetRowData | null): boolean {
  if (!current) return true;
  const c = candidate.updatedAt?.getTime() ?? 0;
  const k = current.updatedAt?.getTime() ?? 0;
  return c > k || (c === k && candidate.month < current.month);
}

function buildHomeworkerRow(
  branch: { id: string; name: string; ownerUserId: string; ownerName: string | null },
  rows: AgentTargetRowData[],
  actual: MonthAmounts,
): YearHomeworkerRow {
  const months = zeroMonths();
  const selfMonths: (number | null)[] = new Array<number | null>(MONTHS_IN_YEAR).fill(null);
  let source: "self" | "admin" = "self";
  // Deterministic note: the most recently updated override note, else the lowest month's.
  let noteRow: AgentTargetRowData | null = null;
  for (const raw of rows) {
    if (raw.branchId !== branch.id || raw.userId !== branch.ownerUserId) continue;
    const r = normalizeHomeworkerRow(raw);
    const i = r.month - 1;
    months[i] = wholePounds(r.targetAmount);
    selfMonths[i] = r.selfAmount !== null ? wholePounds(r.selfAmount) : r.source === "self" ? months[i] : null;
    if (r.source === "admin") {
      source = "admin";
      if (r.note !== null && isBetterNote(r, noteRow)) noteRow = r;
    }
  }
  const note = noteRow?.note ?? null;
  return {
    userId: branch.ownerUserId,
    branchId: branch.id,
    name: branch.ownerName ?? branch.name,
    months,
    selfMonths,
    source,
    note,
    actual,
  };
}

interface TargetBranchSelection {
  admin: boolean;
  manager: boolean;
  selfUserId: string | undefined;
  /** Every active shop in the org (what an admin can edit). */
  shops: BranchRecord[];
  visibleShops: BranchRecord[];
  /** Shop branches whose agents the viewer can see. */
  agentBranches: BranchRecord[];
  visibleHomeworkers: BranchRecord[];
}

/**
 * Which branches a viewer sees on the targets pages: admins all active shops and homeworker
 * branches; a branch manager their own shop; anyone else only themselves. One definition,
 * shared by the whole-year view and getMemberYearTargets.
 */
async function selectTargetBranches(scope: Scope, orgId: string): Promise<TargetBranchSelection> {
  const admin = isAdminRole(scope);
  const manager = !admin && scope.orgRole === "branch_manager";
  // Self-only scope must know who "self" is; never fall back to an unfiltered query.
  if (!admin && !manager && !scope.userId) throw new AppError("Forbidden", 403);
  const selfUserId = admin || manager ? undefined : (scope.userId as string);

  // Validated above, before any query: a self-only caller without an id never reaches the database.
  const allBranches = await targetsRepository.listBranchesByOrg(orgId);
  const shops = allBranches.filter((b) => b.branchType === "shop" && b.isActive);
  const homeworkerBranches = allBranches.filter((b) => b.branchType === "homeworker" && b.ownerUserId);

  let visibleShops = shops;
  let agentBranches = shops;
  let visibleHomeworkers = homeworkerBranches;
  if (manager) {
    if (!scope.branchId) throw new AppError("Branch context required", 400);
    visibleShops = shops.filter((b) => b.id === scope.branchId);
    agentBranches = visibleShops;
    visibleHomeworkers = [];
  } else if (!admin) {
    visibleShops = [];
    visibleHomeworkers = homeworkerBranches.filter((b) => b.ownerUserId === selfUserId);
  }
  return { admin, manager, selfUserId, shops, visibleShops, agentBranches, visibleHomeworkers };
}

/**
 * One member's monthly targets for a year: the sum of their agent-target rows over the branches the
 * viewer can see (a shop agent: their shop rows; a homeworker: their own branch). Whole pounds.
 */
export async function getMemberYearTargets(scope: Scope, userId: string, year: number): Promise<MonthAmounts> {
  const orgId = requireOrgId(scope);
  const { agentBranches, visibleHomeworkers } = await selectTargetBranches(scope, orgId);
  const branchIds = [...agentBranches, ...visibleHomeworkers].map((b) => b.id);
  const [rows, members] = await Promise.all([
    targetsRepository.getAgentTargetRowsForYear(branchIds, year, userId),
    // Only rows in branches the user currently belongs to (a removed membership no longer counts).
    targetsRepository.listMembers(orgId, agentBranches.map((b) => b.id), userId),
  ]);
  const memberBranches = new Set(members.map((m) => m.branchId));
  const months = zeroMonths();
  for (const r of rows) {
    const isOwnHomeworkerBranch = visibleHomeworkers.some((b) => b.id === r.branchId && b.ownerUserId === userId);
    if (!memberBranches.has(r.branchId) && !isOwnHomeworkerBranch) continue;
    if (r.month >= 1 && r.month <= MONTHS_IN_YEAR) months[r.month - 1] += wholePounds(r.targetAmount);
  }
  return months;
}

/**
 * Whole-year targets and actuals, scoped by role:
 * - org_admin / platform_admin (org required): business, every active shop, every shop agent, every homeworker.
 * - branch_manager: their own shop and its agents only (no business, no homeworkers).
 * - agent / homeworker / others: self only. `branches` is [] (shop targets are not shared with agents);
 *   a homeworker sees only their own homeworker row; `business` is null.
 */
export async function getTargetsYear(scope: Scope, year: number, now: Date = new Date()): Promise<TargetsYear> {
  const orgId = requireOrgId(scope);
  const { elapsed, currentMonth } = yearProgress(year, now);
  const { admin, manager, selfUserId, shops, visibleShops, agentBranches, visibleHomeworkers } = await selectTargetBranches(scope, orgId);

  const agentBranchIds = agentBranches.map((b) => b.id);
  const targetBranchIds = [...agentBranchIds, ...visibleHomeworkers.map((b) => b.id)];
  const actualsFilter = admin
    ? { ...TARGETS_ACTUALS }
    : manager
      ? { ...TARGETS_ACTUALS, branchIds: agentBranchIds }
      : { ...TARGETS_ACTUALS, userId: selfUserId };

  const [orgRows, shopRows, agentRows, members, actuals] = await Promise.all([
    admin ? targetsRepository.getOrgTargetsForYear(orgId, year) : Promise.resolve([]),
    targetsRepository.getShopTargetsForYear(visibleShops.map((b) => b.id), year),
    targetsRepository.getAgentTargetRowsForYear(targetBranchIds, year, selfUserId),
    targetsRepository.listMembers(orgId, agentBranchIds, selfUserId),
    targetsRepository.getActualsForYear(orgId, year, actualsFilter),
  ]);
  // A homeworker's branch actual uses the same definition admins see: gross commission of the whole branch.
  const homeworkerBranchIds = visibleHomeworkers.map((b) => b.id);
  const homeworkerActuals =
    admin || homeworkerBranchIds.length === 0
      ? actuals
      : await targetsRepository.getActualsForYear(orgId, year, { ...TARGETS_ACTUALS, branchIds: homeworkerBranchIds });

  const business = admin ? { months: monthsFromRows(orgRows), actual: actualMonths(actuals) } : null;

  const branchRows: YearBranchRow[] = visibleShops.map((b) => ({
    id: b.id,
    name: b.name,
    months: monthsFromRows(shopRows.filter((r) => r.branchId === b.id)),
    actual: actualMonths(actuals.filter((a) => a.branchId === b.id)),
  }));

  // A pending invite is listed like an active agent, but only if they will sell in the shop.
  const pendingSellerKeys = members.some((m) => m.pending)
    ? new Set((await targetsRepository.listSellers(orgId, agentBranchIds)).map((s) => `${s.branchId}|${s.userId}`))
    : new Set<string>();

  const agents: YearAgentRow[] = [];
  for (const m of members) {
    const months = monthsFromRows(
      agentRows
        .filter((r) => r.branchId === m.branchId && r.userId === m.userId)
        .map((r) => ({ month: r.month, amount: r.targetAmount })),
    );
    // A deactivated member only shows while they still carry a target this year.
    const current = m.isActive || pendingSellerKeys.has(`${m.branchId}|${m.userId}`);
    if (!current && !months.some((v) => v > 0)) continue;
    agents.push({
      userId: m.userId,
      name: m.name,
      branchId: m.branchId,
      months,
      actual: actualMonths(actuals.filter((a) => a.branchId === m.branchId && a.userId === m.userId)),
      ...(m.isActive || m.pending ? {} : { inactive: true as const }),
    });
  }

  const homeworkers = visibleHomeworkers.map((b) =>
    buildHomeworkerRow(
      { id: b.id, name: b.name, ownerUserId: b.ownerUserId ?? "", ownerName: b.ownerName },
      agentRows,
      actualMonths(homeworkerActuals.filter((a) => a.branchId === b.id)),
    ),
  );

  const canEdit: YearCanEdit = {
    business: admin,
    shopBranchIds: admin ? shops.map((b) => b.id) : [],
    agentBranchIds: admin || manager ? agentBranchIds : [],
    homeworkers: admin,
    mine: !admin && !manager && holdsHomeworkerRole(scope) && homeworkers.length > 0,
  };

  return { year, elapsed, currentMonth, business, branches: branchRows, agents, homeworkers, canEdit };
}

export async function setBusinessTargets(scope: Scope, actor: RequestActor, input: MonthsInput): Promise<TargetsYear> {
  if (!isAdminRole(scope)) throw new AppError("Only an organisation admin can set the business target", 403);
  const orgId = requireOrgId(scope);
  await targetsRepository.withTransaction((tx) => targetsRepository.upsertOrgTargets(tx, orgId, input.year, input.months));
  await audit(actor, "targets.business.set", orgId, { year: input.year, months: input.months });
  return getTargetsYear(scope, input.year);
}

function monthEntries(months: MonthAmounts): { month: number; value: number }[] {
  return months.map((value, i) => ({ month: i + 1, value }));
}

function indexByMonth(rows: AgentTargetRowData[]): Map<number, AgentTargetRowData> {
  return new Map(rows.map((r) => [r.month, normalizeHomeworkerRow(r)] as const));
}

/**
 * A homeworker sets their own figure. While an admin override is in force for a
 * month, only the remembered self_amount changes (the effective target stays).
 */
function applySelfTargets(
  branchId: string,
  userId: string,
  year: number,
  months: MonthAmounts,
  existing: AgentTargetRowData[],
): AgentTargetRowWrite[] {
  const byMonth = indexByMonth(existing);
  const writes: AgentTargetRowWrite[] = [];
  months.forEach((value, i) => {
    const e = byMonth.get(i + 1);
    const base = { branchId, userId, year, month: i + 1, updatedBy: userId };
    if (!e) {
      if (value === 0) return;
      writes.push({ ...base, targetAmount: String(value), source: "self", selfAmount: String(value), note: null });
    } else if (e.source === "admin") {
      // The admin override stays in force and keeps its author; only the owner's own figure changes.
      writes.push({ ...base, updatedBy: e.updatedBy, targetAmount: e.targetAmount, source: "admin", selfAmount: String(value), note: e.note });
    } else {
      writes.push({ ...base, targetAmount: String(value), source: "self", selfAmount: String(value), note: null });
    }
  });
  return writes;
}

/**
 * An admin override sets the effective target and remembers the owner's own figure.
 * Months whose value already equals the effective target of a non-overridden row are
 * left alone, so only genuinely changed months are marked as overridden.
 */
function applyOverride(
  branchId: string,
  userId: string,
  actorId: string | null,
  year: number,
  entries: { month: number; value: number }[],
  note: string | null,
  existing: AgentTargetRowData[],
): AgentTargetRowWrite[] {
  const byMonth = indexByMonth(existing);
  const writes: AgentTargetRowWrite[] = [];
  entries.forEach(({ month, value }) => {
    const e = byMonth.get(month);
    if (!e && value === 0) return;
    // Same value on an owner-set (or legacy) row: not an override, leave it alone.
    if (e && e.source === "self" && wholePounds(e.targetAmount) === value) return;
    writes.push({
      branchId,
      userId,
      year,
      month,
      targetAmount: String(value),
      source: "admin",
      selfAmount: e?.selfAmount ?? null,
      note,
      updatedBy: actorId ?? userId,
    });
  });
  return writes;
}

export async function setMyTargets(scope: Scope, actor: RequestActor, input: MonthsInput): Promise<TargetsYear> {
  const orgId = requireOrgId(scope);
  if (!holdsHomeworkerRole(scope) || !scope.userId) {
    throw new AppError("Only a homeworker can set their own target", 403);
  }
  const userId = scope.userId;
  const branch = await targetsRepository.findHomeworkerBranchByOwner(orgId, userId);
  if (!branch) throw new AppError("You do not own a homeworker branch", 403);

  await targetsRepository.withTransaction(async (tx) => {
    const existing = await targetsRepository.getAgentTargetRowsForYear([branch.id], input.year, userId, tx, true);
    await targetsRepository.upsertAgentTargetRows(tx, applySelfTargets(branch.id, userId, input.year, input.months, existing));
  });
  await audit(actor, "targets.homeworker.self", orgId, { year: input.year, branchId: branch.id, months: input.months }, userId);
  return getTargetsYear(scope, input.year);
}

async function requireHomeworkerBranch(orgId: string, ownerUserId: string): Promise<{ id: string; name: string }> {
  const branch = await targetsRepository.findHomeworkerBranchByOwner(orgId, ownerUserId);
  if (!branch) throw new AppError("Homeworker not found", 404);
  return branch;
}

export async function setHomeworkerOverride(
  scope: Scope,
  actor: RequestActor,
  userId: string,
  input: OverrideInput,
): Promise<TargetsYear> {
  if (!isAdminRole(scope)) throw new AppError("Only an organisation admin can override a homeworker target", 403);
  const orgId = requireOrgId(scope);
  const branch = await requireHomeworkerBranch(orgId, userId);
  const note = input.note?.trim() ? input.note.trim() : null;

  await targetsRepository.withTransaction(async (tx) => {
    const existing = await targetsRepository.getAgentTargetRowsForYear([branch.id], input.year, userId, tx, true);
    await targetsRepository.upsertAgentTargetRows(
      tx,
      applyOverride(branch.id, userId, actor.userId, input.year, monthEntries(input.months), note, existing),
    );
  });
  await audit(actor, "targets.homeworker.override", orgId, { year: input.year, branchId: branch.id, months: input.months, note }, userId);
  return getTargetsYear(scope, input.year);
}

/** Drops an admin override: months go back to the owner's own figure (or are removed if they had none). */
export async function revertHomeworkerOverride(
  scope: Scope,
  actor: RequestActor,
  userId: string,
  year: number,
): Promise<TargetsYear> {
  if (!isAdminRole(scope)) throw new AppError("Only an organisation admin can revert a homeworker override", 403);
  const orgId = requireOrgId(scope);
  const branch = await requireHomeworkerBranch(orgId, userId);

  await targetsRepository.withTransaction(async (tx) => {
    const overridden = (await targetsRepository.getAgentTargetRowsForYear([branch.id], year, userId, tx, true))
      .map(normalizeHomeworkerRow)
      .filter((r) => r.source === "admin");
    const restore = overridden.filter((r) => r.selfAmount !== null);
    const remove = overridden.filter((r) => r.selfAmount === null);
    await targetsRepository.upsertAgentTargetRows(
      tx,
      restore.map((r) => ({
        branchId: branch.id,
        userId,
        year,
        month: r.month,
        targetAmount: r.selfAmount ?? "0",
        source: "self" as const,
        selfAmount: r.selfAmount,
        note: null,
        updatedBy: actor.userId,
      })),
    );
    await targetsRepository.deleteAgentTargetRows(tx, branch.id, userId, year, remove.map((r) => r.month));
  });
  await audit(actor, "targets.homeworker.revert", orgId, { year, branchId: branch.id, metric: "profit" }, userId);
  return getTargetsYear(scope, year);
}

function assertUnique<T>(items: T[], key: (item: T) => string, message: string) {
  const seen = new Set<string>();
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) throw new AppError(message, 400);
    seen.add(k);
  }
}

/**
 * Saves business, shop and agent targets in ONE transaction. Only the supplied rows are
 * written. A branch_manager may send `agents` for their own branch only.
 */
export async function saveAllocation(scope: Scope, actor: RequestActor, input: AllocationInput): Promise<TargetsYear> {
  const admin = isAdminRole(scope);
  const manager = !admin && scope.orgRole === "branch_manager";
  if (!admin && !manager) throw new AppError("You do not have permission to set targets", 403);

  const shops = input.shops ?? [];
  const agents = input.agents ?? [];
  if (manager) {
    if (input.business || shops.length > 0) {
      throw new AppError("Branch managers can only set agent targets for their own branch", 403);
    }
    if (!scope.branchId || agents.some((a) => a.branchId !== scope.branchId)) {
      throw new AppError("You can only set targets for your own branch", 403);
    }
  }
  const orgId = requireOrgId(scope);

  assertUnique(shops, (s) => s.branchId, "A shop appears more than once");
  assertUnique(agents, (a) => `${a.branchId}|${a.userId}`, "An agent appears more than once for the same branch");

  const branchIds = Array.from(new Set([...shops.map((s) => s.branchId), ...agents.map((a) => a.branchId)]));
  const found = new Map((await targetsRepository.getOrgBranchesByIds(orgId, branchIds)).map((b) => [b.id, b.branchType] as const));
  for (const id of branchIds) {
    const type = found.get(id);
    if (!type) throw new AppError("Branch not found", 404);
    if (type !== "shop") throw new AppError("Homeworker targets are set through the homeworker override", 400);
  }

  const idsByBranch = new Map<string, string[]>();
  for (const a of agents) idsByBranch.set(a.branchId, [...(idsByBranch.get(a.branchId) ?? []), a.userId]);
  for (const [branchId, userIds] of Array.from(idsByBranch.entries())) {
    const members = await targetsRepository.getMemberUserIds(branchId, userIds);
    if (userIds.some((id) => !members.has(id))) throw new AppError("Agent not found in this branch", 404);
  }

  // An admin's shop figure is shared out between the shop's sellers like a grid save, so it needs someone to share it with.
  const sellersByShop = new Map<string, SplitSeller[]>();
  if (admin) {
    for (const s of shops) {
      const sellers = await sellersOf(orgId, s.branchId);
      if (sellers.length === 0) throw new AppError(NO_SELLERS_MESSAGE, 400);
      sellersByShop.set(s.branchId, sellers);
    }
  }
  const shopBranchIds = Array.from(new Set([...shops.map((s) => s.branchId), ...agents.map((a) => a.branchId)])).sort();

  await targetsRepository.withTransaction(async (tx) => {
    if (input.business) await targetsRepository.upsertOrgTargets(tx, orgId, input.year, input.business.months);
    // Branch locks in a fixed order, so concurrent saves queue up and never deadlock.
    for (const id of shopBranchIds) await targetsRepository.lockBranchForUpdate(tx, id);
    // Agent figures first: months an admin or manager changes here are set by hand, exactly like a grid save.
    const touched = new Map<string, Set<number>>();
    for (const a of agents) {
      const existing = await targetsRepository.getAgentTargetRowsForYear([a.branchId], input.year, a.userId, tx);
      const set = touched.get(a.branchId) ?? new Set<number>();
      a.months.forEach((value, i) => {
        if (wholePounds(existing.find((r) => r.month === i + 1)?.targetAmount ?? 0) !== value) set.add(i + 1);
      });
      touched.set(a.branchId, set);
      await targetsRepository.upsertAgentTargetRows(tx, shopAgentWrites(a.branchId, a.userId, input.year, a.months, existing, actor.userId));
    }
    if (admin) {
      for (const branchId of shopBranchIds) {
        const shop = shops.find((s) => s.branchId === branchId);
        // A shop figure is shared over the people not set by hand (the agents just written are set by hand), so shop = sum always holds;
        // with agents only, the shop follows their sum.
        if (shop) await shareShopTarget(tx, branchId, input.year, shop.months, null, sellersByShop.get(branchId) ?? [], actor.userId);
        else await syncShopTarget(tx, branchId, input.year, null);
      }
    } else {
      // A manager divides the shop's target between their agents: the shop total cannot change.
      for (const [branchId, months] of Array.from(touched.entries())) await assertShopBalanced(tx, branchId, input.year, months);
    }
  });

  if (input.business) await audit(actor, "targets.business.set", orgId, { year: input.year, months: input.business.months });
  if (shops.length > 0) await audit(actor, "targets.shop.set", orgId, { year: input.year, branchIds: shops.map((s) => s.branchId) });
  if (agents.length > 0) {
    await audit(actor, "targets.agent.set", orgId, {
      year: input.year,
      agents: agents.map((a) => ({ branchId: a.branchId, userId: a.userId })),
    });
  }
  return getTargetsYear(scope, input.year);
}

// ─── Shop agents: set by hand vs shared out automatically ───

/**
 * A shop agent's year of months. A month whose value changed becomes SET BY HAND ('manual'); an unchanged month keeps
 * its mark if it had one, otherwise it is automatic ('auto' — rows from before this rule, source 'admin', count as automatic).
 */
function shopAgentWrites(
  branchId: string,
  userId: string,
  year: number,
  months: MonthAmounts,
  existing: AgentTargetRowData[],
  actorId: string | null,
): AgentTargetRowWrite[] {
  const byMonth = new Map(existing.filter((r) => r.userId === userId).map((r) => [r.month, r] as const));
  return months.map((value, i) => {
    const e = byMonth.get(i + 1);
    const changed = wholePounds(e?.targetAmount ?? 0) !== value;
    return {
      branchId,
      userId,
      year,
      month: i + 1,
      targetAmount: String(value),
      source: changed || e?.source === "manual" ? "manual" : "auto",
      selfAmount: e?.selfAmount ?? null,
      note: e?.note ?? null,
      updatedBy: actorId,
    };
  });
}

/**
 * A shop's months = the sum of EVERY agent row of the shop for the year (current sellers plus anyone who still holds a
 * target), so the shop total always equals what the grid shows under it. Run in the same transaction as the agent
 * writes. `only` limits it to those months (the others keep their stored shop figure, whatever it is).
 */
async function syncShopTarget(tx: targetsRepository.TargetsExecutor, branchId: string, year: number, only: ReadonlySet<number> | null = null): Promise<void> {
  const rows = await targetsRepository.getAgentTargetRowsForYear([branchId], year, undefined, tx);
  const sums = zeroMonths();
  for (const r of rows) {
    if (r.month >= 1 && r.month <= MONTHS_IN_YEAR) sums[r.month - 1] += wholePounds(r.targetAmount);
  }
  let months = sums;
  if (only) {
    months = zeroMonths();
    for (const c of await targetsRepository.getShopTargetsForYear([branchId], year, tx)) {
      if (c.month >= 1 && c.month <= MONTHS_IN_YEAR) months[c.month - 1] = wholePounds(c.amount);
    }
    only.forEach((m) => {
      months[m - 1] = sums[m - 1];
    });
  }
  await targetsRepository.upsertShopTargetMonths(tx, branchId, year, months);
}

/**
 * Shares a shop figure between the shop's sellers: hand-set people keep theirs, people who no longer sell here but
 * still hold a target are kept, the rest is shared equally in whole pounds (leftovers to the first names) and stored
 * as automatic. Writes the agent rows and the shop months in the caller's transaction. Refuses (400, nothing written
 * by this call) when the kept figures exceed the typed figure, or everyone is kept and it differs from their sum.
 * `only` limits it to those months (1-12).
 */
async function shareShopTarget(
  tx: targetsRepository.TargetsExecutor,
  branchId: string,
  year: number,
  typed: readonly number[],
  only: ReadonlySet<number> | null,
  sellers: readonly SplitSeller[],
  actorId: string | null,
): Promise<{ autoSplit: number; kept: number }> {
  const existing = await targetsRepository.getAgentTargetRowsForYear([branchId], year, undefined, tx);
  const sellerIds = new Set(sellers.map((s) => s.userId));
  const byKey = new Map(existing.map((r) => [`${r.userId}|${r.month}`, r] as const));
  const writes: AgentTargetRowWrite[] = [];
  const autoPeople = new Set<string>();
  const keptPeople = new Set<string>();
  for (let month = 1; month <= MONTHS_IN_YEAR; month++) {
    if (only && !only.has(month)) continue;
    const hand: Record<string, number> = {};
    let fixed = 0;
    for (const r of existing) {
      if (r.month !== month) continue;
      if (!sellerIds.has(r.userId)) fixed += wholePounds(r.targetAmount);
      else if (r.source === "manual") hand[r.userId] = wholePounds(r.targetAmount);
    }
    const total = typed[month - 1] ?? 0;
    const split = splitMonth(total, sellers, hand, fixed);
    if (!split.ok) throw new AppError(refusalMessage(month, split.reason, total, split.handTotal), 400);
    for (const s of sellers) {
      if (hand[s.userId] !== undefined) {
        keptPeople.add(s.userId);
        continue;
      }
      autoPeople.add(s.userId);
      const e = byKey.get(`${s.userId}|${month}`);
      writes.push({ branchId, userId: s.userId, year, month, targetAmount: String(split.amounts[s.userId] ?? 0), source: "auto", selfAmount: e?.selfAmount ?? null, note: e?.note ?? null, updatedBy: actorId });
    }
  }
  await targetsRepository.upsertAgentTargetRows(tx, writes);
  await syncShopTarget(tx, branchId, year, only);
  return { autoSplit: autoPeople.size, kept: keptPeople.size };
}

/**
 * A branch manager only divides the shop's target between their agents: after their writes, every touched month must
 * still add up to the stored shop target (the long-standing exact-balance rule, now enforced here, not just on screen).
 */
async function assertShopBalanced(tx: targetsRepository.TargetsExecutor, branchId: string, year: number, months: ReadonlySet<number>): Promise<void> {
  const [rows, shopRows] = await Promise.all([
    targetsRepository.getAgentTargetRowsForYear([branchId], year, undefined, tx),
    targetsRepository.getShopTargetsForYear([branchId], year, tx),
  ]);
  const ordered = Array.from(months).sort((a, b) => a - b);
  for (const m of ordered) {
    const agents = rows.filter((r) => r.month === m).reduce((s, r) => s + wholePounds(r.targetAmount), 0);
    const shop = shopRows.filter((r) => r.month === m).reduce((s, r) => s + wholePounds(r.amount), 0);
    if (agents !== shop) {
      const pounds = (n: number) => "£" + n.toLocaleString("en-GB");
      throw new AppError(
        `${SPLIT_MONTH_NAMES[m - 1]}: your agents' targets add up to ${pounds(agents)} but the shop target is ${pounds(shop)}. They have to match: move figures between your agents, the shop total can't change here.`,
        400,
      );
    }
  }
}

/** Only the months given: a changed month is set by hand, an unchanged one is left alone. */
function agentEntryWrites(
  branchId: string,
  userId: string,
  year: number,
  entries: { month: number; value: number }[],
  existing: AgentTargetRowData[],
  actorId: string | null,
): AgentTargetRowWrite[] {
  const byMonth = new Map(existing.filter((r) => r.userId === userId).map((r) => [r.month, r] as const));
  return entries.flatMap(({ month, value }) => {
    const e = byMonth.get(month);
    if (wholePounds(e?.targetAmount ?? 0) === value) return [];
    return [{ branchId, userId, year, month, targetAmount: String(value), source: "manual" as const, selfAmount: e?.selfAmount ?? null, note: e?.note ?? null, updatedBy: actorId }];
  });
}

async function sellersOf(orgId: string, branchId: string): Promise<SplitSeller[]> {
  const rows = await targetsRepository.listSellers(orgId, [branchId]);
  return rows.map((r) => ({ userId: r.userId, name: r.name })).sort(byName((s) => s.name));
}

// ─── Targets grid (profit + bookings per person/shop, stretch %, homeworker bonus) ───

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Unlike the legacy year view, the grid fails closed with 403 when there is no organisation context.
function requireGridOrg(scope: Scope): string {
  if (!scope.orgId) throw new AppError("Organisation context required", 403);
  return scope.orgId;
}

function requireGridAdmin(scope: Scope): string {
  if (!isAdminRole(scope)) throw new AppError("Only an organisation admin can manage targets", 403);
  return requireGridOrg(scope);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function gridKey(kind: TargetRowKind, branchId: string, userId: string | null): string {
  return `${kind}:${branchId}:${userId ?? ""}`;
}

/** London day-of-month share of the current month already gone (today counts as gone). */
function monthElapsedShare(now: Date): number {
  const w = toUkWallClock(now);
  const daysInMonth = new Date(Date.UTC(w.year, w.month, 0)).getUTCDate();
  return w.day / daysInMonth;
}

function toMonthArray(entries: { month: number; value: number }[]): number[] {
  const months = zeroMonths();
  for (const e of entries) {
    if (e.month >= 1 && e.month <= MONTHS_IN_YEAR) months[e.month - 1] += e.value;
  }
  return months;
}

/** null when every month is 0/unset. */
function targetOrNull(months: number[]): number[] | null {
  return months.some((m) => m > 0) ? months : null;
}

function sameMonths(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sumMonths(months: number[]): number {
  return months.reduce((a, b) => a + b, 0);
}

function actualArray(rows: ActualRow[]): number[] {
  return toMonthArray(rows.map((r) => ({ month: r.month, value: r.amount }))).map(round2);
}

function byName<T>(name: (item: T) => string) {
  return (a: T, b: T) => name(a).localeCompare(name(b), "en-GB", { sensitivity: "base" });
}

/**
 * A homeworker's override state for the editor: their own figure (legacy rows read as their own),
 * whether an admin override exists, and the note. `isOverridden` is true when ANY month is an admin
 * override row, even one whose value equals their own figure (a note-only save stores exactly that),
 * so Undo can remove it. The note is the most recently updated override note, else the lowest month's.
 */
function buildOverride(rows: AgentTargetRowData[]): GridOverride {
  const selfMonths = zeroMonths();
  let isOverridden = false;
  let noteRow: AgentTargetRowData | null = null;
  for (const raw of rows) {
    const r = normalizeHomeworkerRow(raw);
    if (r.month < 1 || r.month > MONTHS_IN_YEAR) continue;
    const self = r.selfAmount !== null ? wholePounds(r.selfAmount) : r.source === "self" ? wholePounds(r.targetAmount) : null;
    if (self !== null) selfMonths[r.month - 1] = self;
    if (r.source !== "admin") continue;
    isOverridden = true;
    if (r.note !== null && isBetterNote(r, noteRow)) noteRow = r;
  }
  const selfTotal = sumMonths(selfMonths);
  return {
    isOverridden,
    selfTotal: selfTotal > 0 ? selfTotal : null,
    selfMonths: selfTotal > 0 ? selfMonths : null,
    note: noteRow?.note ?? null,
  };
}

/** The note currently displayed for a homeworker's row: the most recently updated override note (ties: lowest month). */
function displayedOverrideNote(existing: AgentTargetRowData[]): string | null {
  let noteRow: AgentTargetRowData | null = null;
  for (const raw of existing) {
    const r = normalizeHomeworkerRow(raw);
    if (r.source === "admin" && r.note !== null && isBetterNote(r, noteRow)) noteRow = r;
  }
  return noteRow?.note ?? null;
}

/**
 * The grid's homeworker profit save. Like applyOverride, but only touches what this save changes:
 * - a month whose value changes is written as an admin override (self figure kept); it takes the supplied note, else keeps its own;
 * - a supplied note edits the months that carried the note that was displayed (even if their value is unchanged);
 * - when nothing changes in value and a note is supplied, the owner's own months are stored as an admin override
 *   with the same values carrying the note (a note-only save);
 * - every other month is not written at all, so its note, updated_by and updated_at stay as they were.
 * `note`: undefined = not supplied, null = clear.
 */
function applyGridOverride(
  branchId: string,
  userId: string,
  actorId: string | null,
  year: number,
  entries: { month: number; value: number }[],
  note: string | null | undefined,
  existing: AgentTargetRowData[],
): AgentTargetRowWrite[] {
  const byMonth = indexByMonth(existing);
  const displayed = displayedOverrideNote(existing);
  const writes: AgentTargetRowWrite[] = [];
  const ownUnchanged: { month: number; row: AgentTargetRowData }[] = [];
  let anyChanged = false;
  const base = { branchId, userId, year, updatedBy: actorId ?? userId };
  for (const { month, value } of entries) {
    const e = byMonth.get(month);
    if (!e && value === 0) continue;
    if (!e || wholePounds(e.targetAmount) !== value) {
      anyChanged = true;
      writes.push({ ...base, month, targetAmount: String(value), source: "admin", selfAmount: e?.selfAmount ?? null, note: note === undefined ? (e?.note ?? null) : note });
    } else if (e.source === "admin") {
      if (note !== undefined && e.note === displayed) {
        writes.push({ ...base, month, targetAmount: e.targetAmount, source: "admin", selfAmount: e.selfAmount, note });
      }
    } else {
      ownUnchanged.push({ month, row: e });
    }
  }
  if (!anyChanged && typeof note === "string") {
    for (const { month, row } of ownUnchanged) {
      if (wholePounds(row.targetAmount) <= 0) continue;
      writes.push({ ...base, month, targetAmount: row.targetAmount, source: "admin", selfAmount: row.selfAmount ?? row.targetAmount, note });
    }
  }
  return writes;
}

/**
 * Builds the admin grid rows. `include` lists row keys that must appear even when they would
 * normally be hidden (a deactivated member with no target, just saved to zero).
 */
async function buildGridRows(
  scope: Scope,
  orgId: string,
  year: number,
  now: Date,
  include: Set<string> = new Set(),
): Promise<GridRow[]> {
  const { visibleShops, agentBranches, visibleHomeworkers } = await selectTargetBranches(scope, orgId);
  const shopIds = visibleShops.map((b) => b.id);
  const agentBranchIds = agentBranches.map((b) => b.id);
  const homeworkerIds = visibleHomeworkers.map((b) => b.id);
  const allIds = [...agentBranchIds, ...homeworkerIds];
  const { year: nowYear } = ukYearMonth(now);
  const hasActuals = year <= nowYear;

  // The average is always "today": a next-year (or past-year) grid uses the same last-12-months figure.
  const window = averageWindow(now);
  const [shopRows, agentRows, members, profitActuals, bookingActuals, settings, bonuses, basis, sellerRecords, breakEvenRows] =
    await Promise.all([
      targetsRepository.getShopTargetsForYear(shopIds, year),
      targetsRepository.getAgentTargetRowsForYear(allIds, year),
      // Homeworker branches too, only to know whether an owner is still a pending invite.
      targetsRepository.listMembers(orgId, allIds),
      hasActuals ? targetsRepository.getActualsForYear(orgId, year, { ...TARGETS_ACTUALS }) : Promise.resolve([]),
      hasActuals ? targetsRepository.getBookingCountsForYear(orgId, year, { ...TARGETS_ACTUALS }) : Promise.resolve([]),
      targetsRepository.getRowSettingsForYear(Array.from(new Set([...shopIds, ...homeworkerIds, ...agentBranchIds])), year),
      targetsRepository.getBonusSettingsForYear(homeworkerIds, year),
      targetsRepository.getAverageBasis(orgId, window.start, window.end),
      targetsRepository.listSellers(orgId, agentBranchIds),
      targetsRepository.getShopBreakEvenForYear(shopIds, year),
    ]);
  const sellerKeys = new Set(sellerRecords.map((s) => `${s.branchId}|${s.userId}`));

  const stretchFor = (branchId: string, userId: string | null): number | null =>
    settings.find((s) => s.branchId === branchId && s.userId === userId && s.metric === "profit")?.stretchPercent ?? null;

  const profitMetric = (target: number[], actual: number[], branchId: string, userId: string | null): GridMetric => ({
    target: targetOrNull(target),
    actual,
    stretchPercent: stretchFor(branchId, userId),
  });

  /** Results are counted; the target is the profit target over this row's own average profit per booking. */
  const bookingsMetric = (profitTarget: number[], actual: number[], basisRows: AverageBasisRow[]): GridBookingsMetric => {
    const average = summariseAverage(basisRows, window);
    const derived = deriveBookingsTarget(targetOrNull(profitTarget), average.profitPerBooking);
    return { target: derived ? derived.months : null, yearTarget: derived ? derived.year : null, actual, stretchPercent: null, average };
  };

  const agentProfit = (branchId: string, userId: string): number[] =>
    toMonthArray(
      agentRows.filter((r) => r.branchId === branchId && r.userId === userId).map((r) => ({ month: r.month, value: wholePounds(r.targetAmount) })),
    );

  // Agent rows first so shops can report how many are listed.
  const agentGridRows: GridRow[] = [];
  for (const m of members) {
    const branch = agentBranches.find((b) => b.id === m.branchId);
    if (!branch) continue;
    const profitTarget = agentProfit(m.branchId, m.userId);
    const key = gridKey("agent", m.branchId, m.userId);
    // Listed: every seller of the shop (pending invites included), plus anyone who still holds a target (a leaver, a manager who stopped selling).
    if (!sellerKeys.has(`${m.branchId}|${m.userId}`) && !include.has(key) && !profitTarget.some((v) => v > 0)) continue;
    agentGridRows.push({
      key,
      kind: "agent",
      branchId: m.branchId,
      branchName: branch.name,
      userId: m.userId,
      name: m.name,
      ...(m.pending ? { pending: true as const } : {}),
      memberCount: null,
      profit: {
        ...profitMetric(profitTarget, actualArray(profitActuals.filter((a) => a.branchId === m.branchId && a.userId === m.userId)), m.branchId, m.userId),
        handSetMonths: agentRows.filter((r) => r.branchId === m.branchId && r.userId === m.userId && r.source === "manual").map((r) => r.month).sort((a, b) => a - b),
      },
      bookings: bookingsMetric(
        profitTarget,
        actualArray(bookingActuals.filter((a) => a.branchId === m.branchId && a.userId === m.userId)),
        basis.filter((r) => r.branchId === m.branchId && r.userId === m.userId),
      ),
      bonus: null,
    });
  }
  agentGridRows.sort((a, b) => a.branchName.localeCompare(b.branchName, "en-GB", { sensitivity: "base" }) || a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }));

  const shopGridRows: GridRow[] = [...visibleShops].sort(byName((b) => b.name)).map((b) => {
    const shopProfit = toMonthArray(shopRows.filter((r) => r.branchId === b.id).map((r) => ({ month: r.month, value: wholePounds(r.amount) })));
    const shopBreakEven = toMonthArray(breakEvenRows.filter((r) => r.branchId === b.id).map((r) => ({ month: r.month, value: wholePounds(r.amount) })));
    return {
    key: gridKey("shop", b.id, null),
    kind: "shop" as const,
    branchId: b.id,
    branchName: b.name,
    userId: null,
    name: b.name,
    memberCount: agentGridRows.filter((r) => r.branchId === b.id).length,
    profit: profitMetric(shopProfit, actualArray(profitActuals.filter((a) => a.branchId === b.id)), b.id, null),
    sellers: sellerRecords.filter((s) => s.branchId === b.id).map((s) => ({ userId: s.userId, name: s.name, ...(s.pending ? { pending: true as const } : {}) })).sort(byName((s) => s.name)),
    // A shop's own average covers every booking made in the shop, agents' or not.
    bookings: bookingsMetric(shopProfit, actualArray(bookingActuals.filter((a) => a.branchId === b.id)), basis.filter((r) => r.branchId === b.id)),
    breakEven: targetOrNull(shopBreakEven),
    bonus: null,
    };
  });

  const homeworkerGridRows: GridRow[] = visibleHomeworkers
    .flatMap((b) => {
      const ownerId = b.ownerUserId;
      if (!ownerId) return [];
      const bonus = bonuses.find((x) => x.branchId === b.id);
      const ownerProfit = agentProfit(b.id, ownerId);
      const pendingOwner = members.find((m) => m.branchId === b.id && m.userId === ownerId && m.pending);
      const row: GridRow = {
        key: gridKey("homeworker", b.id, ownerId),
        kind: "homeworker",
        branchId: b.id,
        branchName: b.name,
        userId: ownerId,
        name: b.ownerName ?? pendingOwner?.name ?? b.name,
        ...(pendingOwner ? { pending: true as const } : {}),
        memberCount: null,
        profit: {
          ...profitMetric(ownerProfit, actualArray(profitActuals.filter((a) => a.branchId === b.id)), b.id, ownerId),
          override: buildOverride(agentRows.filter((r) => r.branchId === b.id && r.userId === ownerId)),
        },
        // A homeworker's average covers their whole branch.
        bookings: bookingsMetric(ownerProfit, actualArray(bookingActuals.filter((a) => a.branchId === b.id)), basis.filter((r) => r.branchId === b.id)),
        bonus: { atTarget: bonus?.bonusAtTarget ?? null, atStretch: bonus?.bonusAtStretch ?? null },
      };
      return [row];
    })
    .sort(byName((r) => r.name));

  return [...shopGridRows, ...agentGridRows, ...homeworkerGridRows];
}

export async function getTargetsGrid(scope: Scope, year: number, now: Date = new Date()): Promise<TargetsGrid> {
  const orgId = requireGridAdmin(scope);
  const { year: currentYear, month: currentMonth } = ukYearMonth(now);
  const rows = await buildGridRows(scope, orgId, year, now);
  return { year, currentYear, currentMonth, monthElapsedShare: monthElapsedShare(now), rows };
}

interface ResolvedGridTarget {
  entityName: string;
  branchName: string;
  /** Agent in a shop who has left (inactive, not a pending invite): allowed only while they hold a target. */
  inactiveMember: boolean;
}

async function resolveGridTarget(orgId: string, input: GridRowInput): Promise<ResolvedGridTarget> {
  const branches = await targetsRepository.listBranchesByOrg(orgId);
  const branch = branches.find((b) => b.id === input.branchId);
  if (!branch) throw new AppError("Branch not found", 404);

  if (input.kind === "shop") {
    if (input.userId !== undefined) throw new AppError("userId is not allowed for a shop row", 400);
    if (branch.branchType !== "shop") throw new AppError("Branch is not a shop", 400);
    // The grid lists active shops only; refuse before anything is written.
    if (!branch.isActive) throw new AppError("Branch not found", 404);
    return { entityName: branch.name, branchName: branch.name, inactiveMember: false };
  }

  if (!input.userId) throw new AppError("userId is required for this row", 400);
  if (input.kind === "homeworker") {
    if (branch.branchType !== "homeworker") throw new AppError("Branch is not a homeworker branch", 400);
    if (!branch.ownerUserId || branch.ownerUserId !== input.userId) throw new AppError("Homeworker not found", 404);
    return { entityName: branch.ownerName ?? branch.name, branchName: branch.name, inactiveMember: false };
  }

  // agent
  if (branch.branchType !== "shop") throw new AppError("Agents are set on a shop branch", 400);
  if (!branch.isActive) throw new AppError("Branch not found", 404);
  const [member] = await targetsRepository.listMembers(orgId, [branch.id], input.userId);
  if (!member) throw new AppError("Agent not found in this branch", 404);
  const left = !member.isActive && !member.pending;
  if (left) {
    const profitRows = await targetsRepository.getAgentTargetRowsForYear([branch.id], input.year, input.userId);
    if (profitRows.length === 0) throw new AppError("Agent not found in this branch", 404);
  }
  return { entityName: member.name, branchName: branch.name, inactiveMember: left };
}

/** Sum of the stored months before a save, or null when nothing was stored. */
async function previousTotal(input: GridRowInput, exec: targetsRepository.TargetsExecutor): Promise<number | null> {
  const { branchId, userId, year } = input;
  if (input.kind === "shop") {
    const rows = await targetsRepository.getShopTargetsForYear([branchId], year, exec);
    return rows.length === 0 ? null : rows.reduce((s, r) => s + wholePounds(r.amount), 0);
  }
  const rows = await targetsRepository.getAgentTargetRowsForYear([branchId], year, userId, exec);
  return rows.length === 0 ? null : rows.reduce((s, r) => s + wholePounds(r.targetAmount), 0);
}

const GRID_AUDIT_ACTION: Record<TargetRowKind, OrgAuditAction> = {
  shop: "targets.shop.set",
  agent: "targets.agent.set",
  homeworker: "targets.homeworker.override",
};

/**
 * Saves one grid row (months + stretch % + homeworker bonus %) in ONE transaction and returns the
 * updated row. Only profit is saved (shop / agent / homeworker override); a bookings target is derived.
 * Shop targets are NOT required to equal the sum of their agents here.
 */
export async function saveGridRow(
  scope: Scope,
  actor: RequestActor,
  input: GridRowInput,
  now: Date = new Date(),
): Promise<GridRow> {
  const orgId = requireGridAdmin(scope);
  if (String(input.metric) !== "profit") {
    throw new AppError("Only profit targets can be set: the bookings target is worked out from the profit target", 400);
  }
  if (input.note !== undefined && input.kind !== "homeworker") {
    throw new AppError("A note applies to homeworker profit targets only", 400);
  }
  if (input.breakEven !== undefined && input.kind !== "shop") {
    throw new AppError("Break-even applies to shops only", 400);
  }
  // undefined = keep each month's existing note; "" / null = clear it.
  const noteInput: string | null | undefined =
    input.note === undefined ? undefined : input.note?.trim() ? input.note.trim() : null;
  const target = await resolveGridTarget(orgId, input);
  const userId = input.kind === "shop" ? null : (input.userId ?? null);
  // A shop target is shared between the people who sell in it; an agent save moves the shop total with it.
  // A shop save that carries break-even looks the sellers up inside the transaction, and only when the target changed.
  const deferSellers = input.kind === "shop" && input.breakEven !== undefined;
  let sellers: SplitSeller[] = input.kind === "homeworker" || deferSellers ? [] : await sellersOf(orgId, input.branchId);
  if (input.kind === "shop" && !deferSellers && sellers.length === 0) throw new AppError(NO_SELLERS_MESSAGE, 400);
  let shared = null as { sellers: number; autoSplit: number; kept: number } | null;
  const bonusProvided = input.kind === "homeworker" && (input.bonusAtTarget !== undefined || input.bonusAtStretch !== undefined);
  let before: number | null = null;
  // Set only when a shop save carries break-even: what was stored before, inside the same transaction.
  let breakEvenBefore = null as number[] | null;
  let targetUnchanged = false;
  let homeworkerWrites: AgentTargetRowWrite[] = [];
  let bonusAtTarget: number | null = input.bonusAtTarget ?? null;
  let bonusAtStretch: number | null = input.bonusAtStretch ?? null;

  await targetsRepository.withTransaction(async (tx) => {
    // Every write to a shop's targets takes the branch lock first, so concurrent saves queue up (even the first ever).
    if (input.kind !== "homeworker") await targetsRepository.lockBranchForUpdate(tx, input.branchId);
    // Read what is replaced and the stored bonus in the same transaction as the writes.
    before = await previousTotal(input, tx);
    if (bonusProvided) {
      const existingBonus = (await targetsRepository.getBonusSettingsForYear([input.branchId], input.year, tx))[0];
      bonusAtTarget = input.bonusAtTarget === undefined ? (existingBonus?.bonusAtTarget ?? null) : input.bonusAtTarget;
      bonusAtStretch = input.bonusAtStretch === undefined ? (existingBonus?.bonusAtStretch ?? null) : input.bonusAtStretch;
    }
    if (input.kind === "shop" && input.breakEven !== undefined) {
      const priorBreakEven = await targetsRepository.getShopBreakEvenForYear([input.branchId], input.year, tx);
      breakEvenBefore = toMonthArray(priorBreakEven.map((r) => ({ month: r.month, value: wholePounds(r.amount) })));
      // A break-even-only save must not leave a "target set" entry: compare the target months and stretch as stored.
      const priorTarget = toMonthArray(
        (await targetsRepository.getShopTargetsForYear([input.branchId], input.year, tx)).map((r) => ({ month: r.month, value: wholePounds(r.amount) })),
      );
      const priorStretch = (await targetsRepository.getRowSettingsForYear([input.branchId], input.year, tx)).find((s) => s.userId === null)?.stretchPercent ?? null;
      // No stored stretch counts as the default, so a first-ever break-even save does not look like a target change.
      targetUnchanged = sameMonths(priorTarget, input.months) && (priorStretch ?? DEFAULT_STRETCH_PERCENT) === input.stretchPercent;
      if (targetUnchanged) {
        // Break-even only: no sharing, no shop/agent/stretch writes, so it works with no sellers or hand-set agent figures.
        await targetsRepository.upsertShopBreakEvenMonths(tx, input.branchId, input.year, input.breakEven, actor.userId);
        return;
      }
      sellers = await sellersOf(orgId, input.branchId);
      if (sellers.length === 0) throw new AppError(NO_SELLERS_MESSAGE, 400);
      await targetsRepository.upsertShopBreakEvenMonths(tx, input.branchId, input.year, input.breakEven, actor.userId);
    }
    if (input.kind === "shop") {
      const counts = await shareShopTarget(tx, input.branchId, input.year, input.months, null, sellers, actor.userId);
      shared = { sellers: sellers.length, ...counts };
    } else if (input.kind === "agent" && userId) {
      const existing = await targetsRepository.getAgentTargetRowsForYear([input.branchId], input.year, undefined, tx, true);
      await targetsRepository.upsertAgentTargetRows(tx, shopAgentWrites(input.branchId, userId, input.year, input.months, existing, actor.userId));
      await syncShopTarget(tx, input.branchId, input.year, null);
    } else if (userId) {
      // Homeworker profit: an admin override (keeps the owner's own figure as self_amount).
      const existing = await targetsRepository.getAgentTargetRowsForYear([input.branchId], input.year, userId, tx, true);
      homeworkerWrites = applyGridOverride(input.branchId, userId, actor.userId, input.year, monthEntries(input.months), noteInput, existing);
      await targetsRepository.upsertAgentTargetRows(tx, homeworkerWrites);
    }
    await targetsRepository.upsertRowSetting(tx, {
      branchId: input.branchId,
      userId,
      year: input.year,
      metric: input.metric,
      stretchPercent: input.stretchPercent,
      updatedBy: actor.userId,
    });
    if (bonusProvided) {
      await targetsRepository.upsertBonusSetting(tx, {
        branchId: input.branchId,
        year: input.year,
        bonusAtTarget,
        bonusAtStretch,
        updatedBy: actor.userId,
      });
    }
  });

  const breakEvenChanged = breakEvenBefore !== null && input.breakEven !== undefined && !sameMonths(breakEvenBefore, input.breakEven);
  if (breakEvenChanged && breakEvenBefore !== null && input.breakEven !== undefined) {
    await audit(actor, "targets.breakeven.set", orgId, {
      year: input.year,
      kind: "shop",
      metric: "profit",
      branchId: input.branchId,
      entityName: target.entityName,
      total: sumMonths(input.breakEven),
      previousTotal: breakEvenBefore.some((m) => m > 0) ? sumMonths(breakEvenBefore) : null,
    });
  }

  // A save that only changed break-even is not a target change.
  if (!(input.breakEven !== undefined && targetUnchanged)) await audit(
    actor,
    GRID_AUDIT_ACTION[input.kind],
    orgId,
    {
      year: input.year,
      metric: input.metric,
      kind: input.kind,
      branchId: input.branchId,
      userId,
      entityName: target.entityName,
      total: sumMonths(input.months),
      previousTotal: before,
      stretchPercent: input.stretchPercent,
      bonusAtTarget: input.kind === "homeworker" ? bonusAtTarget : (input.bonusAtTarget ?? null),
      bonusAtStretch: input.kind === "homeworker" ? bonusAtStretch : (input.bonusAtStretch ?? null),
      // Only what was actually stored: the note appears when at least one written month carries it.
      ...(noteInput !== undefined && homeworkerWrites.some((w) => w.note === noteInput) ? { note: noteInput } : {}),
      ...(shared ? { sellers: shared.sellers, autoSplit: shared.autoSplit, kept: shared.kept } : {}),
      ...(input.kind === "homeworker" ? { monthsWritten: homeworkerWrites.length } : {}),
    },
    userId ?? undefined,
  );

  const key = gridKey(input.kind, input.branchId, userId);
  const rows = await buildGridRows(scope, orgId, input.year, now, new Set([key]));
  const row = rows.find((r) => r.key === key);
  if (!row) throw new AppError("Row not found", 404);
  return row;
}

/**
 * "Back to automatic": clears the set-by-hand mark on one shop agent's months for the year. Figures stay as they are
 * until the next shop save shares them out again. Admin only.
 */
export async function clearHandSet(scope: Scope, actor: RequestActor, userId: string, input: ClearHandSetInput, now: Date = new Date()): Promise<GridRow> {
  const orgId = requireGridAdmin(scope);
  const target = await resolveGridTarget(orgId, { year: input.year, metric: "profit", kind: "agent", branchId: input.branchId, userId, months: zeroMonths(), stretchPercent: 0 });
  const sellers = await sellersOf(orgId, input.branchId);
  await targetsRepository.withTransaction(async (tx) => {
    await targetsRepository.lockBranchForUpdate(tx, input.branchId);
    await targetsRepository.clearHandSetMonths(tx, input.branchId, userId, input.year, actor.userId);
    // Re-share the shop for the year now, so "automatic" never sits next to an old hand-set number. The shop total is
    // unchanged: each month's figure is what the shop's agents add up to, and nothing kept can exceed it.
    const rows = await targetsRepository.getAgentTargetRowsForYear([input.branchId], input.year, undefined, tx);
    const sums = zeroMonths();
    for (const r of rows) if (r.month >= 1 && r.month <= MONTHS_IN_YEAR) sums[r.month - 1] += wholePounds(r.targetAmount);
    if (sellers.length > 0) await shareShopTarget(tx, input.branchId, input.year, sums, null, sellers, actor.userId);
  });
  await audit(
    actor,
    "targets.agent.set",
    orgId,
    { year: input.year, metric: "profit", kind: "agent", branchId: input.branchId, userId, entityName: target.entityName, backToAutomatic: true, resharedBetween: sellers.length },
    userId,
  );
  const key = gridKey("agent", input.branchId, userId);
  const row = (await buildGridRows(scope, orgId, input.year, now, new Set([key]))).find((r) => r.key === key);
  if (!row) throw new AppError("Row not found", 404);
  return row;
}

// ─── History ─────────────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function numberArraySum(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  const nums = value.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0);
}

function historyKind(action: string, meta: Record<string, unknown>): TargetHistoryKind | null {
  if (action === "targets.business.set") return "business";
  if (action === "targets.shop.set" || action === "targets.breakeven.set") return "shop";
  if (action === "targets.agent.set") return "agent";
  if (action.startsWith("targets.homeworker.")) return "homeworker";
  if (action === "targets.bookings.set") {
    const k = meta.kind;
    return k === "shop" || k === "agent" || k === "homeworker" ? k : null;
  }
  return null;
}

/** The single branch / person a legacy row concerned, when it can be derived without a lookup per row. */
function legacyIds(kind: TargetHistoryKind | null, meta: Record<string, unknown>, targetUserId: string | null) {
  const branchIds = [asString(meta.branchId), ...(Array.isArray(meta.branchIds) ? meta.branchIds.map(asString) : [])].filter(
    (v): v is string => v !== null,
  );
  const agentIds = [
    ...(Array.isArray(meta.userIds) ? meta.userIds.map(asString) : []),
    ...(Array.isArray(meta.agents) ? meta.agents.map((a) => asString(asRecord(a).userId)) : []),
  ].filter((v): v is string => v !== null);
  if (kind === "shop") return { branchId: branchIds.length === 1 ? branchIds[0] : null, userId: null };
  if (kind === "agent") return { branchId: null, userId: agentIds.length === 1 ? agentIds[0] : targetUserId };
  if (kind === "homeworker") return { branchId: null, userId: targetUserId };
  return { branchId: null, userId: null };
}

export async function getTargetsHistory(scope: Scope, limit: number): Promise<TargetHistory> {
  const orgId = requireGridAdmin(scope);
  const entries = await organizationAuditService.listTargetEntries(orgId, limit);

  const prepared = entries.map((e) => {
    const meta = asRecord(e.metadata);
    const kind = historyKind(e.action, meta);
    const ids = legacyIds(kind, meta, e.targetUserId);
    return { e, meta, kind, ids };
  });

  // One batched lookup for rows that carry no entityName of their own.
  const branchIds = new Set<string>();
  const userIds = new Set<string>();
  for (const p of prepared) {
    if (asString(p.meta.entityName)) continue;
    if (p.ids.branchId && UUID_RE.test(p.ids.branchId)) branchIds.add(p.ids.branchId);
    if (p.ids.userId) userIds.add(p.ids.userId);
  }
  const names =
    branchIds.size + userIds.size === 0
      ? { branches: new Map<string, string>(), users: new Map<string, string>() }
      : await targetsRepository.getNamesByIds(Array.from(branchIds), Array.from(userIds));

  const items: TargetHistoryItem[] = prepared.map(({ e, meta, kind, ids }) => {
    const metricRaw = meta.metric;
    const metric: TargetMetric | null =
      metricRaw === "bookings" || metricRaw === "profit"
        ? metricRaw
        : e.action === "targets.bookings.set"
          ? "bookings"
          : kind
            ? "profit"
            : null;
    const entityName =
      asString(meta.entityName) ??
      (ids.branchId ? (names.branches.get(ids.branchId) ?? null) : null) ??
      (ids.userId ? (names.users.get(ids.userId) || null) : null);
    return {
      id: e.id,
      at: e.createdAt.toISOString(),
      actorName: e.actorName,
      action: e.action,
      entityName,
      kind,
      metric,
      year: asNumber(meta.year),
      total: asNumber(meta.total) ?? numberArraySum(meta.months),
      sharedBetween: e.action === "targets.shop.set" ? asNumber(meta.sellers) : null,
    };
  });
  return { items };
}
