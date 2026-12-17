import { BALANCES_PATH, balancesHref } from "@/lib/balance-links";

export const TICKETS_PATH = "/agency/departures";
/** Balances has its own page (the old Balances tab here redirects to it). */
export { BALANCES_PATH, balancesHref };

/** Branch managers' dashboard is "Dashboard" at /branch-overview; admins' is "Home". */
export function breadcrumbRoot(isAdmin: boolean): { label: string; href: string } {
  return isAdmin ? { label: "Home", href: "/agency/overview" } : { label: "Dashboard", href: "/branch-overview" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The shop in ?branchId=<uuid>; anything else (missing, malformed) means the whole agency. */
export function branchFromSearch(search: string): string | undefined {
  const v = new URLSearchParams(search).get("branchId");
  return v && UUID.test(v) ? v : undefined;
}
