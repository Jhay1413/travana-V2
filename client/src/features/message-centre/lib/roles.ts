import type { OrgRole } from "@/types/auth/auth.types";

/** Roles that may open and change the Messages page. Same set as /agency/integrations and the server guard. */
export const MESSAGE_CENTRE_PAGE_ROLES: OrgRole[] = ["org_admin", "branch_manager", "platform_admin"];

/** True when the user holds a page role and is not a homeworker (homeworkers are denied even if they also manage). */
export function canManageMessages(roles: readonly OrgRole[]): boolean {
  if (roles.includes("homeworker")) return false;
  return roles.some((role) => MESSAGE_CENTRE_PAGE_ROLES.includes(role));
}
