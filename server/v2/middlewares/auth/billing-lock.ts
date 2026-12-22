import type { Request, Response } from "express";
import { BILLING_LOCKED_CODE, type BillingLockedBody } from "@shared/billing/billing-lock.contract";
import { billingLockService } from "../../modules/billing/billing-lock.service";

/**
 * Paths (after /api or /api/v2) an owner can still reach while the agency is locked: everything under /billing (pay,
 * resume, choose a plan) and the two reads the app needs to start up and show Billing (the agency record and the
 * onboarding state). Everything else is refused for the owner too. /api/auth/* is not behind the org scope at all, so
 * sign-in, sign-out and "who am I" keep working for everyone.
 */
const OWNER_PREFIXES: readonly string[] = ["/billing"];
const OWNER_GET_EXACT: readonly string[] = ["/organizations/me", "/onboarding/state"];

const LOCKED_MESSAGE_OWNER = "Your agency's Travana plan is locked. Open Billing to pay or choose a plan.";
const LOCKED_MESSAGE_STAFF = "Your agency's Travana plan is paused or unpaid. Contact your agency owner.";

/** The request path without the query string and without the /api or /api/v2 prefix. */
export function appPathOf(originalUrl: string): string {
  const queryAt = originalUrl.indexOf("?");
  const path = queryAt === -1 ? originalUrl : originalUrl.slice(0, queryAt);
  const stripped = path.replace(/^\/api(?:\/v2)?(?=\/|$)/, "");
  return stripped.length > 1 ? stripped.replace(/\/+$/, "") : stripped;
}

export function isOwnerAllowedWhileLocked(method: string, path: string): boolean {
  if (OWNER_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return true;
  return method.toUpperCase() === "GET" && OWNER_GET_EXACT.includes(path);
}

function isOwner(req: Request): boolean {
  const roles = req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? ""];
  return roles.includes("org_admin");
}

/**
 * The billing-lock gate, called by orgBranchScope for agency staff once their agency is known (platform admins, with or
 * without impersonation, never reach it). Returns true to carry on; false after it has answered 403 BILLING_LOCKED.
 * A failed lookup lets the request through (and logs): a billing hiccup must not take every agency offline.
 */
export async function enforceBillingLock(req: Request, res: Response): Promise<boolean> {
  const orgId = req.orgId;
  if (!orgId) return true;
  try {
    const lock = await billingLockService.getLock(orgId);
    if (!lock) return true;
    const owner = isOwner(req);
    if (owner && isOwnerAllowedWhileLocked(req.method, appPathOf(req.originalUrl))) return true;
    const body: BillingLockedBody = {
      message: owner ? LOCKED_MESSAGE_OWNER : LOCKED_MESSAGE_STAFF,
      code: BILLING_LOCKED_CODE,
      billing: { status: lock.status, pausedUntil: lock.pausedUntil, owner },
    };
    res.status(403).json(body);
    return false;
  } catch (err) {
    console.error("[billing-lock] lookup failed, letting the request through:", err);
    return true;
  }
}
