import type { AuthUser } from "@/types/auth/auth.types";

type SessionUser = Pick<AuthUser, "role" | "orgRole" | "orgId"> | null | undefined;

/**
 * The user to route by. The loaded session wins (null = confirmed signed out); while it is still loading, the profile
 * persisted from the last visit stands in, so a reload does not flash the wrong screen.
 */
export function effectiveSessionUser(current: SessionUser, stored: SessionUser): SessionUser {
  return current !== undefined ? current : stored;
}

/** True for a deal finder (no agency): such a user gets its own shell and never the agency layout. */
export function isDealFinderUser(user: SessionUser): boolean {
  return !!user && (user.orgRole === "deal_finder" || (!user.orgRole && user.role === "deal_finder"));
}

/** What AuthenticatedRouter renders for this session: the deal finder shell, or the usual staff layout. */
export function routeForSession(current: SessionUser, stored: SessionUser): "deal-finder" | "staff" {
  return isDealFinderUser(effectiveSessionUser(current, stored)) ? "deal-finder" : "staff";
}

/**
 * Whether to load the agency (name, brand colour). Only a user known to have no agency skips it; while nothing is
 * known yet, it loads as it always has.
 */
export function sessionHasOrg(current: SessionUser, stored: SessionUser): boolean {
  return effectiveSessionUser(current, stored)?.orgId !== null;
}
