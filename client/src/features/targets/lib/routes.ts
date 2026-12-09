export const TARGETS_BASE = "/agency/targets";
export const BRANCH_TARGETS_PATH = "/branch/targets";
export const MY_TARGETS_PATH = "/my-targets";

/** A year from a query string, or the fallback when absent or silly. */
export function parseYear(search: string, fallback: number): number {
  const raw = new URLSearchParams(search).get("year");
  const year = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : fallback;
}

/** Years offered in the picker: last year, this year and next. */
export const yearOptions = (currentYear: number): number[] => [currentYear - 1, currentYear, currentYear + 1];

/** Old deep links pick the grid view: /agency/targets/agents, /shops, /homeworkers. Anything else is All. */
export function viewFromPath(pathname: string): "all" | "agent" | "shop" | "homeworker" {
  const rest = pathname.replace(/\/+$/, "").slice(TARGETS_BASE.length).replace(/^\//, "");
  if (rest === "agents") return "agent";
  if (rest === "shops") return "shop";
  if (rest === "homeworkers") return "homeworker";
  return "all";
}
