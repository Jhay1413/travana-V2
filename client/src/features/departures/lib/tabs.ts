import type { DepartureFacets } from "@shared/departures/departures-list.contract";
import type { DeparturesTab } from "../types";

export const TICKETS_PATH = "/agency/departures";
export const BALANCES_PATH = "/agency/departures/balances";

export function tabPath(tab: DeparturesTab): string {
  return tab === "tickets" ? TICKETS_PATH : BALANCES_PATH;
}

export function tabFromPath(path: string): DeparturesTab {
  return path.replace(/\/+$/, "").endsWith("/balances") ? "balances" : "tickets";
}

/** The other tab, wrapping around (Left and Right arrow keys). */
export function adjacentTab(tab: DeparturesTab): DeparturesTab {
  return tab === "tickets" ? "balances" : "tickets";
}

export interface TabCounts {
  tickets: number;
  balances: number;
}

/** Tab badges, from the facets: trips not completed, bookings not fully paid. */
export function tabCounts(facets: Pick<DepartureFacets, "ticketCounts" | "balanceCounts">): TabCounts {
  return { tickets: facets.ticketCounts.todo, balances: facets.balanceCounts.unpaid };
}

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

/** The balances list link, carrying the dashboard's selected shop when there is one. */
export function balancesHref(branchId?: string): string {
  return branchId ? `${BALANCES_PATH}?branchId=${branchId}` : BALANCES_PATH;
}
