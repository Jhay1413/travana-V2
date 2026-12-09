import type { ProfitTrendRow } from "../types";
import { gbp } from "./money";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type BarTone = "met" | "missed" | "current" | "neutral";

export interface TrendBar {
  key: string;
  label: string;
  value: string;
  /** Bar width as a percent of the scale. */
  widthPct: number;
  tone: BarTone;
  /** Dashed target marker position as a percent of the scale; null when this month has no target. */
  markerPct: number | null;
}

export interface TrendModel {
  bars: TrendBar[];
  scaleMax: number;
  /** Line under the card title. */
  subtitle: string;
  /** Line under the bars. */
  footnote: string;
}

function monthIndex(key: string): number {
  return Number(key.slice(5, 7)) - 1;
}

/** "2026-07" to "Jul". */
export function shortMonth(key: string): string {
  return MONTH_SHORT[monthIndex(key)] ?? key;
}

function hasTarget(t: number | null): t is number {
  return t !== null && t > 0;
}

/** Scale max = 1.2 x the largest of (largest target, largest profit); never 0. */
export function trendScaleMax(rows: ProfitTrendRow[]): number {
  const maxTarget = Math.max(0, ...rows.map((r) => (hasTarget(r.target) ? r.target : 0)));
  const maxProfit = Math.max(0, ...rows.map((r) => r.profit));
  const max = Math.max(maxTarget, maxProfit) * 1.2;
  return max > 0 ? max : 1;
}

function toneFor(row: ProfitTrendRow, isCurrent: boolean, anyTarget: boolean): BarTone {
  if (!anyTarget || !hasTarget(row.target)) return "neutral";
  if (isCurrent) return "current";
  return row.profit >= row.target ? "met" : "missed";
}

/** Bars, markers, scale and copy for "Profit by month against target". `currentMonthKey` is YYYY-MM in London. */
export function buildTrendModel(rows: ProfitTrendRow[], currentMonthKey: string): TrendModel {
  const scaleMax = trendScaleMax(rows);
  const anyTarget = rows.some((r) => hasTarget(r.target));
  const bars = rows.map((r): TrendBar => ({
    key: r.month,
    label: shortMonth(r.month),
    value: gbp(r.profit),
    widthPct: Math.min(100, Math.max(0, (r.profit / scaleMax) * 100)),
    tone: toneFor(r, r.month === currentMonthKey, anyTarget),
    markerPct: hasTarget(r.target) ? Math.min(100, (r.target / scaleMax) * 100) : null,
  }));

  const targets = [...new Set(rows.filter((r) => hasTarget(r.target)).map((r) => r.target as number))];
  const inRange = rows.some((r) => r.month === currentMonthKey);
  const toDate = inRange ? ` ${MONTH_LONG[monthIndex(currentMonthKey)]} is to date.` : "";
  const scale = `Scale to ${gbp(scaleMax)}.`;

  let subtitle: string;
  let footnote: string;
  if (!anyTarget) {
    subtitle = `No target is set for these months.${toDate}`;
    footnote = `No target set, so there is no dashed line. ${scale}`;
  } else if (targets.length === 1) {
    subtitle = `Green met the ${gbp(targets[0])} target, orange missed it.${toDate}`;
    footnote = `Dashed line: ${gbp(targets[0])} target. ${scale}`;
  } else {
    subtitle = `Green met that month's target, orange missed it.${toDate}`;
    footnote = `Dashed line: each month's own target. ${scale}`;
  }
  return { bars, scaleMax, subtitle, footnote };
}
