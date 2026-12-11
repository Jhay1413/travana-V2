import type { RequestHandler } from "express";
import { denyOrgRole, requireAnyOrgRole } from "../../middlewares/auth/require-org-role";
import type { OrgRole } from "../../utils/scope";

/** Roles that may manage the Messages page. Same set as the WhatsApp templates router. */
export const MESSAGE_CENTRE_PAGE_ROLES: OrgRole[] = ["org_admin", "branch_manager", "platform_admin"];

/** Managers only, never homeworkers (even when they also manage). */
export const messageCentrePageGuard: RequestHandler[] = [
  requireAnyOrgRole(MESSAGE_CENTRE_PAGE_ROLES),
  denyOrgRole(["homeworker"]),
];
