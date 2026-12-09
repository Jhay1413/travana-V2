import type { BookingsAverage, GridRow, GridRowKind, MetricSeries, TargetMetric } from "../types";
import { MONTH_FULL, MONTH_SHORT, countOf, fmt, full, money, sum } from "./grid-format";

/** "all" is the Company view (the first button, test id targets-view-all): the Company row plus every group. */
export type GridView = "all" | GridRowKind;

/** Where "now" sits in the current year: month index 0 to 11 and the share of that month gone. */
export interface GridClock {
  monthIndex: number;
  share: number;
}

export function clockOf(grid: { currentMonth: number; monthElapsedShare: number }): GridClock {
  return { monthIndex: Math.min(11, Math.max(0, grid.currentMonth - 1)), share: grid.monthElapsedShare };
}

/** A target counts as set only when it has something in it (a total of 0 is "not set"). */
export function hasTarget(series: MetricSeries): boolean {
  return series.target !== null && sum(series.target) > 0;
}

/** The target months when set, otherwise null. */
export function targetOf(row: GridRow, metric: TargetMetric): number[] | null {
  const series = row[metric];
  return series.target !== null && hasTarget(series) ? series.target : null;
}

/** Full past months plus the current month's share: where the target says we should be today. */
export function paceTarget(target: readonly number[], clock: GridClock): number {
  return sum(target.slice(0, clock.monthIndex)) + target[clock.monthIndex] * clock.share;
}

/** Actuals from January to the current month. */
export function yearToDate(actual: readonly number[], clock: GridClock): number {
  return sum(actual.slice(0, clock.monthIndex + 1));
}

export type BarTone = "gold" | "short" | "live";

export interface CellModel {
  month: number;
  top: string;
  muted: boolean;
  /** Visually hidden text that tells screen readers what the figure is (months to come show a target, not a result). */
  srText?: string;
  title: string;
  bar: { pct: number; tone: BarTone } | null;
}

export interface YearCellModel {
  top: string;
  bottom: string;
  /** Bookings: how the figure was worked out. */
  title?: string;
}

export interface RowModel {
  key: string;
  name: string;
  sub: string;
  cells: CellModel[];
  year: YearCellModel;
}

export type GridMode = "actual" | "plan";

/** The one read-only Company row: key, test ids and "not editable" all hang off this. */
export const COMPANY_KEY = "company";

const monthSum = (rows: readonly GridRow[], pick: (r: GridRow) => number[] | null): number[] =>
  Array.from({ length: 12 }, (_, m) => sum(rows.map((r) => pick(r)?.[m] ?? 0)));

/** Company = shops plus homeworkers (agents are already inside their shop). The single definition the Company row and the headline target both use. */
export function companySeries(rows: readonly GridRow[], metric: TargetMetric): MetricSeries {
  const top = agencyRows(rows);
  const anyTarget = top.some((r) => targetOf(r, metric));
  const target = anyTarget ? monthSum(top, (r) => targetOf(r, metric)) : null;
  return {
    target,
    actual: monthSum(top, (r) => r[metric].actual),
    stretchPercent: null,
    // Rows without a bookings target add nothing; the year is the sum of the rows' own year figures.
    ...(metric === "bookings" && target ? { yearTarget: sum(top.map((r) => { const t = targetOf(r, metric); return t ? yearTargetOf(r.bookings, t) : 0; })) } : {}),
  };
}

/** The year target of the Company: what the hero shows and what the Company row's year cell shows. */
export const companyTarget = (rows: readonly GridRow[], metric: TargetMetric): number => {
  const c = companySeries(rows, metric);
  return c.target ? yearTargetOf(c, c.target) : 0;
};

/** The year figure of a series: bookings come from the year calculation (a little under the months added up), profit from the months. */
function yearTargetOf(series: MetricSeries, target: readonly number[]): number {
  return series.yearTarget ?? sum(target);
}

/** Why a bookings row has no target when it cannot be worked out; the wording the owner asked for. */
export function noAverageText(average: BookingsAverage): string {
  return average.bookingsCounted === 0
    ? "No bookings target yet: no bookings in the last 12 months to work out an average."
    : "No bookings target yet: the average profit per booking over the last 12 months is not above zero.";
}

/** The "no bookings target yet" state of a bookings row that has a profit target but no usable average (never for a profit row). */
function noAverageNote(row: GridRow, metric: TargetMetric): string | null {
  if (metric !== "bookings") return null;
  const average = row.bookings.average;
  return average && average.profitPerBooking === null ? noAverageText(average) : null;
}

/** "100 bookings = £15,000 ÷ £150 average profit per booking (40 bookings, last 12 months)". */
export function bookingsBasis(row: GridRow): string | null {
  const average = row.bookings.average;
  const profit = row.profit.target;
  const year = row.bookings.yearTarget;
  if (!average || average.profitPerBooking === null || !profit || year == null) return null;
  return `${year} bookings = ${money(sum(profit))} ÷ ${money(average.profitPerBooking)} average profit per booking (${countOf(average.bookingsCounted, "booking")}, last 12 months)`;
}

/** The shops' break-even added up month by month, or null when no shop has one. */
export function companyBreakEvenMonths(rows: readonly GridRow[]): number[] | null {
  const shops = rows.filter((r) => r.kind === "shop" && sum(r.breakEven ?? []) > 0);
  return shops.length > 0 ? monthSum(shops, (r) => r.breakEven ?? null) : null;
}

/** The Company break-even for the year: the sum of the shops' (0 = not set). */
export const companyBreakEven = (rows: readonly GridRow[]): number => sum(companyBreakEvenMonths(rows) ?? []);

/** A synthetic row so the Company goes through the same cell, bar and year-cell rules as every other row. */
export function companyRow(rows: readonly GridRow[]): GridRow {
  return {
    key: COMPANY_KEY,
    kind: "shop",
    branchId: "",
    branchName: "",
    userId: null,
    name: "Company",
    memberCount: null,
    profit: companySeries(rows, "profit"),
    bookings: companySeries(rows, "bookings"),
    bonus: null,
    breakEven: companyBreakEvenMonths(rows),
  };
}

export function rowSub(row: GridRow, allRows: readonly GridRow[]): string {
  if (row.key === COMPANY_KEY) return "Shops plus homeworkers";
  if (row.kind === "homeworker") return "Homeworker";
  if (row.kind === "agent") return row.profit.handSetMonths?.length ? `${row.branchName} · set by hand` : row.branchName;
  const count = row.memberCount ?? allRows.filter((r) => r.kind === "agent" && r.branchId === row.branchId).length;
  return countOf(count, "agent");
}

export function buildRowModel(row: GridRow, allRows: readonly GridRow[], metric: TargetMetric, mode: GridMode, clock: GridClock): RowModel {
  const target = targetOf(row, metric);
  const actual = row[metric].actual;
  const note = target ? null : noAverageNote(row, metric);
  const cells: CellModel[] = [];
  for (let m = 0; m < 12; m++) {
    const name = MONTH_SHORT[m];
    if (mode === "actual") {
      if (m > clock.monthIndex) {
        // Months still to come have no results yet: show the plan figure (no bar), as the next-year view does.
        cells.push({
          month: m,
          top: target ? fmt(target[m], metric) : "—",
          muted: true,
          ...(target ? { srText: "target" } : {}),
          title: target ? `${name} target: ${full(target[m], metric)}` : note ? `${name}: ${note}` : `${name}: no target set`,
          bar: null,
        });
        continue;
      }
      const a = actual[m] ?? 0;
      if (!target) {
        cells.push({ month: m, top: fmt(a, metric), muted: true, title: note ? `${name}: ${full(a, metric)}. ${note}` : `${name}: ${full(a, metric)}, no target set`, bar: null });
        continue;
      }
      if (target[m] <= 0) {
        cells.push({ month: m, top: fmt(a, metric), muted: false, title: `${name}: ${full(a, metric)}, no target for this month`, bar: null });
        continue;
      }
      const pct = (a / target[m]) * 100;
      const live = m === clock.monthIndex;
      cells.push({
        month: m,
        top: fmt(a, metric),
        muted: false,
        title: `${name}${live ? " so far: " : ": "}${full(a, metric)} of ${full(target[m], metric)} (${Math.round(pct)}%)`,
        bar: { pct, tone: live ? "live" : pct >= 100 ? "gold" : "short" },
      });
    } else {
      cells.push({
        month: m,
        top: target ? fmt(target[m], metric) : "—",
        muted: !target,
        title: target ? `${name} target: ${full(target[m], metric)}` : note ? `${name}: ${note}` : `${name}: no target set`,
        bar: null,
      });
    }
  }

  let year: YearCellModel;
  if (mode === "actual") {
    const y = yearToDate(actual, clock);
    const annual = target ? yearTargetOf(row[metric], target) : 0;
    const basis = target && metric === "bookings" ? bookingsBasis(row) : null;
    year = target
      ? { top: fmt(y, metric), bottom: `${Math.round((y / annual) * 100)}% of ${fmt(annual, metric)}`, ...(basis ? { title: basis } : {}) }
      : { top: fmt(y, metric), bottom: note ? "no bookings target yet" : "no target", ...(note ? { title: note } : {}) };
  } else {
    const basis = target && metric === "bookings" ? bookingsBasis(row) : null;
    year = target
      ? { top: fmt(yearTargetOf(row[metric], target), metric), bottom: "year target", ...(basis ? { title: basis } : {}) }
      : { top: "—", bottom: note ? "no bookings target yet" : "not set", ...(note ? { title: note } : {}) };
  }
  // Profit only: a break-even adds to the row's sub-line and to the tooltip of each month that has one.
  const breakEven = metric === "profit" ? (row.breakEven ?? null) : null;
  const beTotal = sum(breakEven ?? []);
  const beLabel = row.key === COMPANY_KEY ? "shops' break-even" : "break-even";
  const sub = rowSub(row, allRows) + (beTotal > 0 ? ` · ${beLabel} ${fmt(beTotal, "profit")}` : "");
  const withTips = breakEven ? cells.map((c) => (breakEven[c.month] > 0 ? { ...c, title: `${c.title} · ${beLabel} ${money(breakEven[c.month])}` } : c)) : cells;
  return { key: row.key, name: row.name, sub, cells: withTips, year };
}

export interface GroupModel {
  kind: GridRowKind | "company";
  label: string;
  note: string;
  rows: GridRow[];
}

const GROUPS: ReadonlyArray<{ kind: GridRowKind; label: string; note: string }> = [
  { kind: "shop", label: "SHOPS", note: "Shops can carry more than one target" },
  { kind: "agent", label: "SHOP AGENTS", note: "" },
  { kind: "homeworker", label: "HOMEWORKERS", note: "" },
];

export function buildGroups(rows: readonly GridRow[], view: GridView): GroupModel[] {
  const groups: GroupModel[] = GROUPS.filter((g) => view === "all" || view === g.kind).map((g) => ({ ...g, rows: rows.filter((r) => r.kind === g.kind) }));
  // The read-only Company row sits on top of the Company view (value "all") only.
  return view === "all" ? [{ kind: "company", label: "COMPANY", note: "", rows: [companyRow(rows)] }, ...groups] : groups;
}

/** Shops and homeworkers: agents are already inside their shop, so they are left out of company totals. */
export const agencyRows = (rows: readonly GridRow[]): GridRow[] => rows.filter((r) => r.kind !== "agent");

export type KpiTone = "gold" | "white" | "good" | "bad";

export interface Kpi {
  key: string;
  label: string;
  value: string;
  sub: string;
  tone: KpiTone;
}

const signed = (ratio: number): string => `${ratio >= 1 ? "+" : ""}${Math.round((ratio - 1) * 100)}%`;

/** This year: results against target. */
export function buildYearKpis(rows: readonly GridRow[], metric: TargetMetric, year: number, clock: GridClock): Kpi[] {
  const top = agencyRows(rows);
  const tg = companyTarget(rows, metric);
  const ac = sum(top.map((r) => yearToDate(r[metric].actual, clock)));
  const pc = sum(top.map((r) => {
    const t = targetOf(r, metric);
    return t ? paceTarget(t, clock) : 0;
  }));
  const withTarget = rows.filter((r) => targetOf(r, metric));
  const onPace = withTarget.filter((r) => yearToDate(r[metric].actual, clock) >= paceTarget(targetOf(r, metric) ?? [], clock)).length;
  const monthTarget = sum(top.map((r) => targetOf(r, metric)?.[clock.monthIndex] ?? 0));
  const monthActual = sum(top.map((r) => r[metric].actual[clock.monthIndex] ?? 0));
  const ahead = ac >= pc;
  return [
    { key: "target", label: `Company target ${year}`, value: full(tg, metric), sub: "Shops plus homeworkers", tone: "gold" },
    { key: "achieved", label: "Achieved so far", value: full(ac, metric), sub: tg > 0 ? `${Math.round((ac / tg) * 100)}% of the year target` : "No year target set", tone: "white" },
    {
      key: "pace",
      label: "Against pace",
      value: pc > 0 ? signed(ac / pc) : "—",
      sub: "Where target says you should be today",
      tone: pc > 0 ? (ahead ? "good" : "bad") : "white",
    },
    { key: "on-pace", label: "On or ahead of pace", value: `${onPace} of ${withTarget.length}`, sub: "People and shops with a target", tone: "white" },
    { key: "month", label: `${MONTH_FULL[clock.monthIndex]} so far`, value: full(monthActual, metric), sub: `of ${full(monthTarget, metric)} this month`, tone: "white" },
  ];
}

/** The month (0 to 11) with the biggest company target, or null when no target is set. Earliest month wins a tie. */
export function biggestMonth(rows: readonly GridRow[], metric: TargetMetric): number | null {
  const totals = Array.from({ length: 12 }, (_, m) => sum(agencyRows(rows).map((r) => targetOf(r, metric)?.[m] ?? 0)));
  const max = Math.max(...totals);
  return max > 0 ? totals.indexOf(max) : null;
}

/** Next year: targets only. */
export function buildPlanKpis(nextRows: readonly GridRow[], thisRows: readonly GridRow[], metric: TargetMetric, year: number): Kpi[] {
  const t7 = companyTarget(nextRows, metric);
  const t6 = companyTarget(thisRows, metric);
  // Bookings targets cannot be set (they are worked out), so only profit targets are counted.
  const total = nextRows.length;
  const unset = nextRows.reduce((n, r) => n + (targetOf(r, "profit") ? 0 : 1), 0);
  const peak = biggestMonth(nextRows, metric);
  return [
    { key: "target", label: `Company target ${year}`, value: full(t7, metric), sub: "Shops plus homeworkers", tone: "gold" },
    {
      key: "change",
      label: `Change on ${year - 1} target`,
      value: t6 > 0 ? signed(t7 / t6) : "—",
      sub: `from ${full(t6, metric)}`,
      tone: t6 > 0 ? (t7 >= t6 ? "good" : "bad") : "white",
    },
    { key: "set", label: "Targets set", value: `${total - unset} of ${total}`, sub: "Every person and shop", tone: "white" },
    { key: "unset", label: "Still to set", value: String(unset), sub: "Listed under Needs attention", tone: unset ? "bad" : "good" },
    { key: "peak", label: "Biggest month", value: peak === null ? "—" : MONTH_FULL[peak], sub: "Peak booking season", tone: "white" },
  ];
}
