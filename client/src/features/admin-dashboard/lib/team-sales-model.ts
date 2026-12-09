import type { PeriodFigures, TeamSalesPeriods, TeamSalesResponse, TeamSalesRow } from "../types";
import { gbp, gbp2, perBooking } from "./money";

export type TeamView = "all" | "agency" | "shop" | "home";
export type TeamMetric = "profit" | "sales" | "bookings";

export const TEAM_VIEWS: Array<{ value: TeamView; label: string }> = [
  { value: "all", label: "All" },
  { value: "agency", label: "Agency" },
  { value: "shop", label: "Shop" },
  { value: "home", label: "Homeworkers" },
];

export const TEAM_METRICS: Array<{ value: TeamMetric; label: string }> = [
  { value: "profit", label: "Profit" },
  { value: "sales", label: "Sales value" },
  { value: "bookings", label: "Bookings" },
];

export interface MemberTag {
  kind: "shop" | "home";
  label: string;
}

export interface ShopOption {
  id: string;
  name: string;
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name);
}

/** Distinct non-homeworker branches found on the rows, alphabetical. */
export function shopOptions(rows: Array<Pick<TeamSalesRow, "isHomeworker" | "branches">>): ShopOption[] {
  const seen = new Map<string, ShopOption>();
  for (const row of rows) {
    if (row.isHomeworker) continue;
    for (const b of row.branches) if (!seen.has(b.id)) seen.set(b.id, { id: b.id, name: b.name });
  }
  return [...seen.values()].sort(byName);
}

/** The selected shop if it still exists, else the first alphabetically; null when there are no shops. */
export function resolveShop(shops: ShopOption[], selectedId: string | null): string | null {
  if (selectedId && shops.some((s) => s.id === selectedId)) return selectedId;
  return shops[0]?.id ?? null;
}

/** "Houghton shop" / "Homeworker"; a non-homeworker with no branch gets no tag. */
export function memberTag(row: Pick<TeamSalesRow, "isHomeworker" | "branches">, shopName?: string | null): MemberTag | null {
  if (row.isHomeworker) return { kind: "home", label: "Homeworker" };
  // In the Shop view every row is that shop's figures, so the tag is the selected shop.
  if (shopName) return { kind: "shop", label: `${shopName} shop` };
  const first = [...row.branches].sort(byName)[0];
  return first ? { kind: "shop", label: `${first.name} shop` } : null;
}

export function filterTeamRows(rows: TeamSalesRow[], view: TeamView, shopId: string | null): TeamSalesRow[] {
  switch (view) {
    case "all":
      return rows;
    case "agency":
      return rows.filter((r) => !r.isHomeworker);
    case "home":
      return rows.filter((r) => r.isHomeworker);
    case "shop":
      return rows.filter((r) => !r.isHomeworker && r.branches.some((b) => b.id === shopId));
  }
}

/** Highest month profit first; ties by name so the order is stable. */
export function sortTeamRows(rows: TeamSalesRow[]): TeamSalesRow[] {
  return [...rows].sort((a, b) => b.month.profit - a.month.profit || a.name.localeCompare(b.name));
}

export function viewName(view: TeamView, shopName: string | null): string {
  if (view === "all") return "Everyone";
  if (view === "agency") return "Agency staff";
  if (view === "home") return "Homeworkers";
  return `${shopName ?? "Shop"} shop`;
}

export function teamSubtitle(name: string, people: number): string {
  return `${name} · ${people} ${people === 1 ? "person" : "people"} · highest this month first`;
}

/** What a Today / This week / This month cell shows for the chosen metric. */
export function metricText(figures: PeriodFigures, metric: TeamMetric): string {
  if (metric === "sales") return gbp(figures.sales);
  if (metric === "bookings") return String(figures.bookings);
  return gbp(figures.profit);
}

/** Month profit per booking, "£183.75"; a dash with no bookings. */
export function avgText(month: PeriodFigures): string {
  return month.bookings > 0 ? gbp2(perBooking(month.profit, month.bookings)) : "–";
}

/**
 * Percent of target for display: never 100% while something is still to go (floor), never negative.
 * At or over target it rounds normally.
 */
export function percentOfTarget(profit: number, target: number): number {
  if (!(target > 0)) return 0;
  const raw = Math.max(0, (profit / target) * 100);
  return profit < target ? Math.floor(raw) : Math.round(raw);
}

export interface TargetProgress {
  pct: number;
  /** Bar fill, capped at 100. */
  barPct: number;
  line: string;
}

/** Null when no target is set (the cell shows "No target set"). */
export function targetProgress(row: Pick<TeamSalesRow, "month" | "target" | "toGo">): TargetProgress | null {
  if (!(row.target > 0)) return null;
  const pct = percentOfTarget(row.month.profit, row.target);
  return { pct, barPct: Math.min(100, Math.max(0, pct)), line: `${pct}% of ${gbp(row.target)} · ${gbp(row.toGo)} to go` };
}

function addFigures(a: PeriodFigures, b: PeriodFigures): PeriodFigures {
  return { profit: a.profit + b.profit, sales: a.sales + b.sales, bookings: a.bookings + b.bookings };
}

const ZERO: PeriodFigures = { profit: 0, sales: 0, bookings: 0 };

function isZero(f: PeriodFigures): boolean {
  return f.profit === 0 && f.sales === 0 && f.bookings === 0;
}

/**
 * The unassigned bucket has no row of its own (every deal should have an owner), but on the All view its figures
 * stay in the totals so the total row is the true total. Null when there is nothing to add.
 */
export function unassignedForTotals(view: TeamView, unassigned: TeamSalesPeriods): TeamSalesPeriods | null {
  return view === "all" && !(isZero(unassigned.today) && isZero(unassigned.week) && isZero(unassigned.month)) ? unassigned : null;
}

export interface TeamTotals extends TeamSalesPeriods {
  /** Σ month profit ÷ Σ month bookings. */
  avgText: string;
  /** Σ each row's own target. */
  target: number;
  /** Σ each row's own shortfall (never target minus profit). */
  toGo: number;
  /** "29% of £10,000 combined" over rows that have a target only; "No targets set" when none does. */
  targetLine: string;
}

/** Totals over the visible rows, plus the unassigned bucket when it is shown. */
export function teamTotals(rows: TeamSalesRow[], unassigned: TeamSalesPeriods | null): TeamTotals {
  const sum = (key: keyof TeamSalesPeriods): PeriodFigures => {
    const rowsSum = rows.reduce((t, r) => addFigures(t, r[key]), ZERO);
    return unassigned ? addFigures(rowsSum, unassigned[key]) : rowsSum;
  };
  const month = sum("month");
  const target = rows.reduce((t, r) => t + r.target, 0);
  const toGo = rows.reduce((t, r) => t + r.toGo, 0);
  return {
    today: sum("today"),
    week: sum("week"),
    month,
    avgText: avgText(month),
    target,
    toGo,
    targetLine: combinedTargetLine(rows),
  };
}

/** Profit of the rows that have a target divided by the sum of those targets; people without a target are left out. */
export function combinedTargetLine(rows: TeamSalesRow[]): string {
  const withTarget = rows.filter((r) => r.target > 0);
  if (withTarget.length === 0) return "No targets set";
  const target = withTarget.reduce((t, r) => t + r.target, 0);
  const profit = withTarget.reduce((t, r) => t + r.month.profit, 0);
  return `${percentOfTarget(profit, target)}% of ${gbp(target)} combined`;
}

/** Shop chip and shop row only make sense when the page is not already scoped to one branch. */
export function shopViewAvailable(pageBranchId: string | undefined): boolean {
  return pageBranchId === undefined;
}

/** Shop falls back to All when the header picker already scopes the page to one shop. */
export function effectiveView(view: TeamView, pageBranchId: string | undefined): TeamView {
  return view === "shop" && !shopViewAvailable(pageBranchId) ? "all" : view;
}

export interface TeamSalesView {
  rows: TeamSalesRow[];
  totals: TeamTotals;
  name: string;
  subtitle: string;
  totalLabel: string;
}

/** Everything the Team sales table needs for one view. */
export function buildTeamSalesView(data: TeamSalesResponse, view: TeamView, shopId: string | null): TeamSalesView {
  const shops = shopOptions(data.rows);
  const shopName = shops.find((s) => s.id === shopId)?.name ?? null;
  const rows = sortTeamRows(filterTeamRows(data.rows, view, shopId));
  const name = viewName(view, shopName);
  return {
    rows,
    totals: teamTotals(rows, unassignedForTotals(view, data.unassigned)),
    name,
    subtitle: teamSubtitle(name, rows.length),
    totalLabel: `Total, ${name.toLowerCase()}`,
  };
}

/**
 * The Shop view from its own server response (`/team-sales?branchId=<shop>`): that shop's actual deals,
 * rows tagged with the selected shop, and the server's totals (which include its unassigned bucket, shown in no row).
 */
export function buildShopSalesView(shopData: TeamSalesResponse, shopName: string): TeamSalesView {
  const rows = sortTeamRows(shopData.rows);
  const name = viewName("shop", shopName);
  const t = shopData.totals;
  return {
    rows,
    totals: {
      today: t.today,
      week: t.week,
      month: t.month,
      avgText: avgText(t.month),
      target: t.target,
      toGo: t.toGo,
      targetLine: combinedTargetLine(rows),
    },
    name,
    subtitle: teamSubtitle(name, rows.length),
    totalLabel: `Total, ${name.toLowerCase()}`,
  };
}
