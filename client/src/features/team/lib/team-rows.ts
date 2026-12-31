import type { OrgMember } from "@/features/organization/api/organization.api";
import type { PendingInvite } from "@/features/invite/api/invite.api";
import type { TeamOverview, TeamRow, TeamStatus } from "../types";
import { isMemberSuspended } from "./role-helpers";
import { extraRoles } from "./team-roles";
import { inviteLine, seenLine } from "./team-time";

export const STATUS_WORD: Record<TeamStatus, string> = {
  active: "Active",
  off: "Off today",
  invited: "Invite sent",
  paused: "Access paused",
  unknown: "No data",
};

export const STATUS_DOT: Record<TeamStatus, string> = {
  active: "#10B981",
  off: "#F59E0B",
  invited: "#6366F1",
  paused: "#B91C1C",
  unknown: "#9CA3AF",
};

export const NO_SHOP_TEXT = "No shop";
export const HOME_TEXT = "Home";

export interface ShopRef {
  id: string;
  name: string;
}

/** Active, suspended or on leave: paused wins over off. */
export function deriveStatus(opts: { suspended: boolean; leaveUntil: string | null }): TeamStatus {
  if (opts.suspended) return "paused";
  return opts.leaveUntil ? "off" : "active";
}

export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]);
  return letters.join("").slice(0, 2).toUpperCase() || "?";
}

/** "Houghton shop"; a name that already ends in "shop" is left alone. */
export function shopLabel(name: string): string {
  return /\bshop$/i.test(name.trim()) ? name.trim() : `${name.trim()} shop`;
}

function worksFromText(homeworker: boolean, shopNames: string[]): string {
  if (homeworker) return HOME_TEXT;
  return shopNames.length > 0 ? shopNames.join(", ") : NO_SHOP_TEXT;
}

function inviteName(inv: PendingInvite): string {
  const full = [inv.firstName, inv.lastName]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return full || inv.email;
}

export interface BuildRowsInput {
  members: OrgMember[];
  invites: PendingInvite[];
  /** Active shops; membership of anything else (home branches) is not a shop. */
  shops: ShopRef[];
  overview: TeamOverview | undefined;
  now: Date;
  /** Branch managers: the overview only covers their own shop, so people without an entry are out of scope. */
  scoped?: boolean;
}

/** Members first, then pending invites. Suspended people keep their activity line; leave wins for everyone else. */
export function buildRows({ members, invites, shops, overview, now, scoped = false }: BuildRowsInput): TeamRow[] {
  const shopById = new Map(shops.map((s) => [s.id, s.name]));
  const info = new Map((overview?.members ?? []).map((m) => [m.userId, m]));

  const memberRows = members.map((m): TeamRow => {
    const suspended = isMemberSuspended(m);
    const homeworker = m.user.orgRole === "homeworker";
    // A suspended person's memberships are all inactive; still show where they worked.
    const shopIds = homeworker
      ? []
      : m.branches.filter((b) => (suspended || b.isActive) && shopById.has(b.branchId)).map((b) => b.branchId);
    const known = info.get(m.user.id);
    const leaveUntil = known?.leaveUntil ?? null;
    const primary = m.user.orgRole ?? "agent";
    const inScope = !scoped || !!known;
    // Never claim someone is working when there is no data: out-of-scope people get a neutral status (paused is
    // still known from the roster).
    const status = (!inScope || !overview) && !suspended ? "unknown" : deriveStatus({ suspended, leaveUntil });
    return {
      id: m.user.id,
      kind: "member",
      name: m.user.name,
      email: m.user.email,
      roles: [primary, ...extraRoles(primary, m.roles)],
      shopIds,
      worksFrom: worksFromText(homeworker, shopIds.map((id) => shopById.get(id) ?? "")),
      homeworker,
      status,
      inScope,
      // No overview entry means nothing is known (still loading, or outside a manager's shop): show no line.
      seen: known ? seenLine({ lastActiveAt: known.lastActiveAt, leaveUntil, now, paused: suspended }) : "",
    };
  });

  const inviteRows = invites.map((inv): TeamRow => {
    const homeworker = inv.orgRole === "homeworker";
    const shopIds = !homeworker && inv.branchId && shopById.has(inv.branchId) ? [inv.branchId] : [];
    return {
      id: inv.userId,
      kind: "invite",
      name: inviteName(inv),
      email: inv.email,
      roles: [inv.orgRole ?? "agent", ...(inv.alsoSells ? ["agent"] : [])],
      shopIds,
      worksFrom: worksFromText(homeworker, inv.branchName ? [inv.branchName] : []),
      homeworker,
      status: "invited",
      inScope: true,
      seen: inviteLine(inv.invitedAt),
    };
  });

  return [...memberRows, ...inviteRows];
}

/** "all", "home", "invites", "paused" or "shop:<branchId>". */
export type TeamFilter = string;

export const shopFilter = (branchId: string): TeamFilter => `shop:${branchId}`;

export function matchesFilter(row: TeamRow, filter: TeamFilter): boolean {
  if (filter === "all") return true;
  if (filter === "home") return row.homeworker;
  if (filter === "invites") return row.kind === "invite";
  if (filter === "paused") return row.status === "paused";
  if (filter.startsWith("shop:")) return row.shopIds.includes(filter.slice(5));
  return true;
}

/** Name or email, any case; empty search matches everyone. */
export function matchesSearch(row: TeamRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q);
}

export function filterRows(rows: TeamRow[], filter: TeamFilter, query: string): TeamRow[] {
  return rows.filter((r) => matchesFilter(r, filter) && matchesSearch(r, query));
}

export interface FilterChip {
  key: TeamFilter;
  label: string;
}

/** All, one chip per shop, Homeworkers, Invites, Paused. */
export function filterChips(shops: ShopRef[]): FilterChip[] {
  return [
    { key: "all", label: "All" },
    ...shops.map((s) => ({ key: shopFilter(s.id), label: s.name })),
    { key: "home", label: "Homeworkers" },
    { key: "invites", label: "Invites" },
    { key: "paused", label: "Paused" },
  ];
}

/** "3 of 7 shown. Click Manage to change a role or access." */
export function teamSub(shown: number, total: number): string {
  return `${shown} of ${total} shown. Click Manage to change a role or access.`;
}

/**
 * The row to show in the Manage panel: the picked person if they still exist, otherwise the first row that is
 * visible under the current filter and search. Null when nobody is visible (the panel shows its empty state).
 */
export function selectedRow(rows: TeamRow[], visible: TeamRow[], pickedId: string | null): TeamRow | null {
  return rows.find((r) => r.id === pickedId) ?? visible[0] ?? null;
}
