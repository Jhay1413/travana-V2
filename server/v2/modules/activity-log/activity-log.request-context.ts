import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";
import { getUserId } from "../../utils/get-user-id";

export interface ActivityRequestInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

/** What the log can learn from the request being served, read when the row is written (so the auth middleware has run by then). */
export interface ActivityAmbient extends ActivityRequestInfo {
  userId: string | null;
  orgId: string | null;
  impersonating: boolean;
  /** True for a Super Admin working outside any agency (no impersonation): an edit they make to an agency is still theirs, not the agency's. */
  platformAdmin: boolean;
  /** Impersonating, or a Super Admin: what the log shows as "(Super Admin)" next to the name. */
  superAdminActing: boolean;
}

const storage = new AsyncLocalStorage<Request>();

/** IP and browser of a request (req.ip honours the app's trust-proxy setting; the raw header is client-controlled). */
export function requestInfoOf(req: Request): ActivityRequestInfo {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || null,
    userAgent: (req.headers?.["user-agent"] as string | undefined) ?? null,
  };
}

/** Mounted once at the top of the v2 router so services can log without being handed the request. */
export function activityRequestContext(req: Request, _res: Response, next: NextFunction): void {
  storage.run(req, next);
}

/** The request being served right now, or null outside one (a cron job, a unit test). */
export function currentActivityRequest(): ActivityAmbient | null {
  const req = storage.getStore();
  if (!req) return null;
  const impersonating = req.impersonating === true;
  const platformAdmin = !impersonating && req.orgRole === "platform_admin";
  return {
    ...requestInfoOf(req),
    userId: getUserId(req),
    orgId: req.orgId || null,
    impersonating,
    platformAdmin,
    superAdminActing: impersonating || platformAdmin,
  };
}

export function currentRequestInfo(): ActivityRequestInfo | null {
  const ambient = currentActivityRequest();
  return ambient ? { ipAddress: ambient.ipAddress, userAgent: ambient.userAgent } : null;
}
