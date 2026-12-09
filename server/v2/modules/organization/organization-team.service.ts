import { AppError } from '../../utils/error-handler';
import { NO_ORGANISATION_CODE } from '../../utils/no-organisation';
import { ukDateString } from '../../utils/london-dates';
import { organizationAuditService } from './organization-audit.service';
import {
  organizationTeamRepository,
  type ApprovedLeaveRow,
  type ShopStaffRow,
  type UserNameRow,
} from './organization-team.repository';
import type {
  TeamHistory,
  TeamHistoryDetail,
  TeamHistoryItem,
  TeamOverview,
  TeamOverviewShop,
  TeamViewer,
} from './organization.types';

export const DEFAULT_TEAM_HISTORY_LIMIT = 6;
export const MAX_TEAM_HISTORY_LIMIT = 50;

/** Roles that staff a shop. social_media_manager and referral_agent alone do not cover it. */
const COVERING_ROLES = new Set(['org_admin', 'branch_manager', 'agent']);

const DAY_MS = 86_400_000;

function nextDay(ymd: string): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/**
 * Last day of the approved leave covering `today`, extended across leaves that start the day
 * after (or overlap) the previous one. Null when no approved leave covers today.
 */
export function leaveUntilFor(spans: Array<Pick<ApprovedLeaveRow, 'fromDate' | 'toDate'>>, today: string): string | null {
  let end: string | null = null;
  for (const s of spans) {
    if (s.fromDate <= today && today <= s.toDate && (end === null || s.toDate > end)) end = s.toDate;
  }
  if (end === null) return null;
  let extended = true;
  while (extended) {
    extended = false;
    const limit = nextDay(end);
    for (const s of spans) {
      if (s.fromDate <= limit && s.toDate > end) {
        end = s.toDate;
        extended = true;
      }
    }
  }
  return end;
}

function personName(r: { firstName: string | null; lastName: string | null; name: string | null }): string {
  const full = `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim();
  return full || (r.name ?? '').trim();
}

function groupLeaves(rows: ApprovedLeaveRow[]): Map<string, ApprovedLeaveRow[]> {
  const byUser = new Map<string, ApprovedLeaveRow[]>();
  for (const r of rows) {
    const list = byUser.get(r.userId) ?? [];
    list.push(r);
    byUser.set(r.userId, list);
  }
  return byUser;
}

// --- change-log mapping -------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** A percent stored as a number or a numeric string; null for an explicit null, undefined when absent/invalid. */
function percent(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
}

function put<K extends keyof TeamHistoryDetail>(detail: TeamHistoryDetail, key: K, value: TeamHistoryDetail[K] | undefined): void {
  if (value !== undefined) detail[key] = value;
}

/** Builds `detail` from whatever the action stores. Unknown or malformed metadata gives {}. */
export function buildHistoryDetail(action: string, metadata: unknown, branchNames: Map<string, string>): TeamHistoryDetail {
  const m = asRecord(metadata);
  const detail: TeamHistoryDetail = {};
  const branchId = str(m.branchId);
  const branchName = branchId ? branchNames.get(branchId) : undefined;
  switch (action) {
    case 'member.role.change':
      put(detail, 'fromRole', str(m.from));
      put(detail, 'toRole', str(m.to));
      break;
    case 'user.role.add':
    case 'user.role.remove':
      put(detail, 'role', str(m.role));
      break;
    case 'member.branch.assign':
      put(detail, 'branchName', branchName);
      put(detail, 'role', str(m.orgRole));
      break;
    case 'member.branch.unassign':
    case 'homeworker.archive':
      put(detail, 'branchName', branchName);
      break;
    case 'member.profile.update':
      put(detail, 'fields', strings(m.fields));
      break;
    case 'invite.send':
    case 'invite.resend':
      put(detail, 'email', str(m.email));
      put(detail, 'role', str(m.orgRole));
      put(detail, 'branchName', branchName);
      break;
    case 'invite.revoke':
      put(detail, 'email', str(m.email));
      break;
    case 'homeworker.share.change':
      put(detail, 'branchName', branchName);
      put(detail, 'fromSharePercent', percent(m.fromSharePercent));
      put(detail, 'toSharePercent', percent(m.toSharePercent));
      break;
    default:
      break;
  }
  return detail;
}

function subjectUserId(targetUserId: string | null, metadata: unknown): string | null {
  return targetUserId ?? str(asRecord(metadata).userId) ?? null;
}

function resolveSubjectName(
  userId: string | null,
  metadata: unknown,
  names: Map<string, string>,
): string | null {
  const fromUser = userId ? names.get(userId) : undefined;
  if (fromUser) return fromUser;
  const m = asRecord(metadata);
  // A revoked invite's user row is gone; the name and email were kept in metadata.
  const recorded = `${str(m.firstName) ?? ''} ${str(m.lastName) ?? ''}`.trim();
  return recorded || str(m.email) || null;
}

function toNameMap(rows: UserNameRow[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of rows) {
    const n = personName(r);
    if (n) map.set(r.id, n);
  }
  return map;
}

// --- service ------------------------------------------------------------------

export const organizationTeamService = {
  /**
   * Last-seen, leave and shop-cover facts for the Teams page. A fixed four queries
   * (members, shops+staff, roles, approved leaves) however big the team is.
   */
  async getOverview(viewer: TeamViewer, now: Date = new Date()): Promise<TeamOverview> {
    const today = ukDateString(now);
    const isAdmin = viewer.orgRole === 'org_admin' || viewer.orgRole === 'platform_admin';
    if (!viewer.orgId) throw new AppError('No organisation context', 403, true, NO_ORGANISATION_CODE);
    if (!isAdmin && viewer.orgRole !== 'branch_manager') {
      throw new AppError('You do not have permission to perform this action', 403);
    }
    // A manager sees only their own shop; without one there is nothing they may see.
    const ownShopId = isAdmin ? null : viewer.branchType === 'shop' ? viewer.branchId : null;
    if (!isAdmin && !ownShopId) return { today, members: [], shops: [] };

    const [memberRows, shopRows, roleRows, leaveRows] = await Promise.all([
      organizationTeamRepository.listVisibleMembers(viewer.orgId, ownShopId),
      organizationTeamRepository.listShopStaff(viewer.orgId),
      organizationTeamRepository.listRoles(viewer.orgId),
      organizationTeamRepository.listApprovedLeavesEndingOnOrAfter(viewer.orgId, today),
    ]);

    const leavesByUser = groupLeaves(leaveRows);
    const leaveUntil = (userId: string): string | null => leaveUntilFor(leavesByUser.get(userId) ?? [], today);

    const members = memberRows.map((r) => ({
      userId: r.userId,
      lastActiveAt: r.lastActiveAt ? r.lastActiveAt.toISOString() : null,
      leaveUntil: leaveUntil(r.userId),
    }));

    return { today, members, shops: buildShops(shopRows, roleRows, leaveUntil, ownShopId) };
  },

  /** Newest-first change log for admins. */
  async getHistory(orgId: string, limit: number = DEFAULT_TEAM_HISTORY_LIMIT): Promise<TeamHistory> {
    if (!orgId) throw new AppError('No organisation context', 403, true, NO_ORGANISATION_CODE);
    const take = Math.min(Math.max(Math.trunc(limit) || DEFAULT_TEAM_HISTORY_LIMIT, 1), MAX_TEAM_HISTORY_LIMIT);
    const rows = await organizationAuditService.listTeamEntries(orgId, take);
    if (rows.length === 0) return { items: [] };

    const userIds = new Set<string>();
    const branchIds = new Set<string>();
    for (const r of rows) {
      const id = subjectUserId(r.targetUserId, r.metadata);
      if (id) userIds.add(id);
      const b = str(asRecord(r.metadata).branchId);
      if (b) branchIds.add(b);
    }
    const [userRows, branchRows] = await Promise.all([
      organizationTeamRepository.findUserNames([...userIds]),
      organizationTeamRepository.findBranchNames(orgId, [...branchIds]),
    ]);
    const names = toNameMap(userRows);
    const branchNames = new Map(branchRows.map((b) => [b.id, b.name]));

    const items: TeamHistoryItem[] = rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      actorName: r.actorName,
      action: r.action,
      subjectName: resolveSubjectName(subjectUserId(r.targetUserId, r.metadata), r.metadata, names),
      detail: buildHistoryDetail(r.action, r.metadata, branchNames),
    }));
    return { items };
  },
};

function buildShops(
  rows: ShopStaffRow[],
  roleRows: Array<{ userId: string; role: string }>,
  leaveUntil: (userId: string) => string | null,
  onlyShopId: string | null,
): TeamOverviewShop[] {
  const rolesByUser = new Map<string, Set<string>>();
  for (const r of roleRows) {
    const set = rolesByUser.get(r.userId) ?? new Set<string>();
    set.add(r.role);
    rolesByUser.set(r.userId, set);
  }

  const shopNames = new Map<string, string>();
  const shopOrder: string[] = [];
  // shopId -> userId -> person (deduped: one row per membership, but be defensive)
  const staffByShop = new Map<string, Map<string, { name: string }>>();
  const shopsOfUser = new Map<string, Set<string>>();
  const roleOfRows = new Map<string, Set<string>>(); // userId -> membership roles seen

  for (const r of rows) {
    if (!shopNames.has(r.branchId)) {
      shopNames.set(r.branchId, r.branchName);
      shopOrder.push(r.branchId);
      staffByShop.set(r.branchId, new Map());
    }
    if (!r.userId) continue;
    const roles = roleOfRows.get(r.userId) ?? new Set<string>();
    if (r.memberRole) roles.add(r.memberRole);
    roleOfRows.set(r.userId, roles);
  }

  const covers = (userId: string): boolean => {
    const all = new Set<string>([...(rolesByUser.get(userId) ?? []), ...(roleOfRows.get(userId) ?? [])]);
    return [...all].some((role) => COVERING_ROLES.has(role));
  };

  for (const r of rows) {
    if (!r.userId || !covers(r.userId)) continue;
    staffByShop.get(r.branchId)?.set(r.userId, { name: personName(r) });
    const set = shopsOfUser.get(r.userId) ?? new Set<string>();
    set.add(r.branchId);
    shopsOfUser.set(r.userId, set);
  }

  const shops: TeamOverviewShop[] = [];
  for (const shopId of shopOrder) {
    if (onlyShopId && shopId !== onlyShopId) continue;
    const people = [...(staffByShop.get(shopId) ?? new Map<string, { name: string }>())]
      .map(([userId, p]) => ({
        userId,
        name: p.name,
        offToday: leaveUntil(userId) !== null,
        otherShops: [...(shopsOfUser.get(userId) ?? [])]
          .filter((id) => id !== shopId)
          .map((id) => shopNames.get(id) ?? '')
          .filter((n) => n !== '')
          .sort((a, b) => a.localeCompare(b)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    shops.push({
      branchId: shopId,
      name: shopNames.get(shopId) ?? '',
      covered: people.some((p) => !p.offToday),
      people,
    });
  }
  return shops;
}
