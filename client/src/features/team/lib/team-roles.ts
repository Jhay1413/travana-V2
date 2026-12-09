/** Role names, pill colours and one-line help for the Teams & Roles page (Owner, Manager, Agent, Homeworker first). */

export type PageRole = "org_admin" | "branch_manager" | "agent" | "homeworker" | "social_media_manager" | "referral_agent";

export interface PageRoleInfo {
  name: string;
  help: string;
  bg: string;
  fg: string;
  /** Extra roles use a neutral pill; the design's four keep their own colours. */
  border?: string;
}

/** The design's four roles first, then the two extra roles this app also has. */
export const PAGE_ROLES: readonly PageRole[] = [
  "org_admin",
  "branch_manager",
  "agent",
  "homeworker",
  "social_media_manager",
  "referral_agent",
];

export const ROLE_INFO: Record<PageRole, PageRoleInfo> = {
  org_admin: { name: "Owner", help: "Full access, including team and roles.", bg: "#1F2D44", fg: "#fff" },
  branch_manager: {
    name: "Manager",
    help: "Runs a shop: their team, quotes, bookings and targets for that shop.",
    bg: "#DBEAFE",
    fg: "#1D4ED8",
  },
  agent: {
    name: "Agent",
    help: "Works in a shop: quotes and bookings for their own clients.",
    bg: "#F1F4F8",
    fg: "#1F2D44",
  },
  homeworker: {
    name: "Homeworker",
    help: "Works from home: quotes and bookings for their own clients.",
    bg: "#FEF3C7",
    fg: "#92400E",
  },
  social_media_manager: {
    name: "Social Media Manager",
    help: "Posts and answers the inbox. Social quotes only.",
    bg: "#E5E7EB",
    fg: "#374151",
  },
  referral_agent: {
    name: "Referral partner",
    help: "Referral hub only.",
    bg: "#F3F4F6",
    fg: "#4B5563",
    border: "#CBD5E1",
  },
};

/** The pill for the "also sells" extra role on an owner or manager. */
export const ALSO_SELLS = { name: "Also sells", bg: "#fff", fg: "#4B5563", border: "#CBD5E1" } as const;

export function isPageRole(role: string | null | undefined): role is PageRole {
  return !!role && (PAGE_ROLES as readonly string[]).includes(role);
}

/** Display name: Owner, Manager, Agent, Homeworker, Social Media Manager, Referral partner. */
export function roleName(role: string | null | undefined): string {
  if (isPageRole(role)) return ROLE_INFO[role].name;
  if (!role) return "Agent";
  const spaced = role.replace(/_/g, " ").trim();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : "Agent";
}

/** "an agent", "a manager", "an owner". */
export function roleWithArticle(role: string | null | undefined): string {
  const name = roleName(role).toLowerCase();
  return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
}

export function roleHelp(role: string | null | undefined): string {
  return isPageRole(role) ? ROLE_INFO[role].help : "";
}

/** Roles other than the primary one that the pills should show, without duplicates. */
export function extraRoles(primary: string | null | undefined, roles: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const r of roles ?? []) if (r !== primary && !out.includes(r)) out.push(r);
  return out;
}

/** True when a role may be set from the Manage panel's role control. Homeworker is invite-only. */
export function isAssignableInPanel(role: PageRole, currentRole: string | null | undefined): boolean {
  return role !== "homeworker" || currentRole === "homeworker";
}
