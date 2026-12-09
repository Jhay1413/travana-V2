/** Role labels and pill colours for the shared RolePill (drawer, bulk invite page, role pickers). */

export type DisplayRole = "org_admin" | "branch_manager" | "agent" | "social_media_manager" | "homeworker" | "referral_agent";

export interface RoleDisplay {
  label: string;
  blurb: string;
  /** Tailwind classes for the role pill (light + dark). */
  pill: string;
}

export const ROLE_DISPLAY: Record<DisplayRole, RoleDisplay> = {
  org_admin: { label: "Owner / Admin", blurb: "Everything, including billing and settings", pill: "bg-role-owner-bg text-role-owner-fg" },
  branch_manager: { label: "Branch Manager", blurb: "Runs a branch and its team", pill: "bg-role-branch-bg text-role-branch-fg" },
  agent: { label: "Agent", blurb: "Works their own clients and quotes", pill: "bg-role-agent-bg text-role-agent-fg" },
  social_media_manager: { label: "Social Media Manager", blurb: "Posts and answers the inbox", pill: "bg-role-social-bg text-role-social-fg" },
  homeworker: { label: "Homeworker", blurb: "Works from home with their own branch", pill: "bg-role-home-bg text-role-home-fg" },
  referral_agent: { label: "Referral partner", blurb: "Referral hub only", pill: "bg-role-referral-bg text-role-referral-fg" },
};

export function roleDisplay(role: string | null | undefined): RoleDisplay {
  return role && role in ROLE_DISPLAY ? ROLE_DISPLAY[role as DisplayRole] : ROLE_DISPLAY.agent;
}
