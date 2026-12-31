import type { OrgMember } from "@/features/organization/api/organization.api";
import type { MemberStatus } from "../types";
import { isMemberSuspended } from "./role-helpers";

export function memberStatus(m: OrgMember): MemberStatus {
  return isMemberSuspended(m) ? "suspended" : "active";
}

export function isSelf(m: OrgMember, currentUserId: string | null | undefined): boolean {
  return !!currentUserId && m.user.id === currentUserId;
}

export function isHomeworkerMember(m: OrgMember): boolean {
  return m.user.orgRole === "homeworker";
}

/** An admin or branch manager who also holds the agent role (shown read-only as "Also sells"). */
export function alsoSells(m: OrgMember): boolean {
  const primary = m.user.orgRole;
  if (primary !== "org_admin" && primary !== "branch_manager") return false;
  return (m.roles ?? []).includes("agent");
}

export interface SellsControl {
  checked: boolean;
  /** Why the viewer cannot flip it, or null when they can. */
  lockedReason: string | null;
}

/** The "Also sells (Agent)" switch for a member: null unless their main role is Owner or Manager. */
export function sellsControl(m: OrgMember, viewer: { isAdmin: boolean; suspended: boolean }): SellsControl | null {
  const primary = m.user.orgRole;
  if (primary !== "org_admin" && primary !== "branch_manager") return null;
  let lockedReason: string | null = null;
  if (!viewer.isAdmin) lockedReason = "Only the owner can change roles.";
  else if (viewer.suspended) lockedReason = "Restore access before changing this.";
  return { checked: alsoSells(m), lockedReason };
}

/** The same switch for someone still on an invite: only a pending Branch Manager can be given the Agent role. */
export function inviteSellsControl(roles: readonly string[], viewer: { isAdmin: boolean }): SellsControl | null {
  const [primary, ...extra] = roles;
  if (primary !== "branch_manager") return null;
  return { checked: extra.includes("agent"), lockedReason: viewer.isAdmin ? null : "Only the owner can change roles." };
}

export function activeBranches(m: OrgMember): OrgMember["branches"] {
  return m.branches.filter((b) => b.isActive);
}

/** Status word shown next to the dot: never colour alone. */
export const STATUS_WORD: Record<MemberStatus | "invited", string> = {
  active: "Active",
  suspended: "Suspended",
  invited: "Invited",
};
