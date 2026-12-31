import type { TeamHistoryItem } from "../types";
import { roleName, roleWithArticle } from "./team-roles";
import { shortDate } from "./team-time";

export const HISTORY_MAX = 6;

const GENERIC = "team details updated";

function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "not set" : `${value}%`;
}

/** Line 1 of a change, like "Tina Hay changed from Agent to Manager". Degrades to "<Name>: team details updated". */
export function historyWhat(item: TeamHistoryItem): string {
  const d = item.detail ?? {};
  const name = item.subjectName?.trim() || "";
  const who = name || "A team member";
  const generic = name ? `${name}: ${GENERIC}` : "Team details updated";

  switch (item.action) {
    case "member.role.change":
      return d.fromRole && d.toRole ? `${who} changed from ${roleName(d.fromRole)} to ${roleName(d.toRole)}` : generic;
    case "member.suspend":
      return `${who}'s access paused`;
    case "member.reactivate":
      return `${who}'s access restored`;
    case "member.remove":
      return `${who} removed from the team`;
    case "member.branch.assign":
      return d.branchName ? `${who} now also works from ${d.branchName}` : generic;
    case "member.branch.unassign":
      return d.branchName ? `${who} no longer works from ${d.branchName}` : generic;
    case "member.profile.update":
      return `${who}'s details updated`;
    case "invite.send": {
      const to = name || d.email || "";
      return to && d.role ? `${to} invited as ${roleWithArticle(d.role)}` : generic;
    }
    case "invite.resend": {
      const to = name || d.email || "a team member";
      return `Invite to ${to} sent again`;
    }
    case "invite.revoke":
      return `Invite to ${d.email || "a team member"} cancelled`;
    case "user.role.add":
      if (d.role === "agent") return `${who} now also sells`;
      return d.role ? `${who} now also has the ${roleName(d.role)} role` : generic;
    case "user.role.remove":
      if (d.role === "agent") return `${who} no longer sells`;
      return d.role ? `${who} no longer has the ${roleName(d.role)} role` : generic;
    case "homeworker.share.change":
      return d.fromSharePercent === undefined && d.toSharePercent === undefined
        ? generic
        : `${who}'s commission share changed from ${percent(d.fromSharePercent)} to ${percent(d.toSharePercent)}`;
    case "homeworker.archive":
      return `${who} archived`;
    default:
      return generic;
  }
}

/** Line 2, like "James Love · Sat 5 Dec 2026". */
export function historyWhen(item: TeamHistoryItem): string {
  const date = shortDate(item.at);
  return date ? `${item.actorName} · ${date}` : item.actorName;
}

export function buildHistory(items: readonly TeamHistoryItem[]): Array<{ id: string; what: string; when: string }> {
  return items.slice(0, HISTORY_MAX).map((i) => ({ id: i.id, what: historyWhat(i), when: historyWhen(i) }));
}
