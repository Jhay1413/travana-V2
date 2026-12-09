import { gbp, plural } from "@/lib/money";
import type { ForwardMonthRow } from "../types";
import { monthShort, monthYear } from "./dates";

/** Pixel height of the tallest possible bar. */
export const BAR_AREA_PX = 250;
export const DEFAULT_SELECTED_INDEX = 1;

/** "£950" under a thousand, "£6.4k" up to a million, then "£1.2m". Integer rounding; negatives get the sign before the £. */
export function shortMoney(n: number): string {
  const a = Math.abs(n);
  const r = Math.round(a);
  const sign = n < 0 && r > 0 ? "−" : "";
  if (r < 1000) return `${sign}£${r}`;
  const thousands = Math.round(a / 100) / 10;
  if (thousands < 1000) return `${sign}£${thousands.toFixed(1)}k`;
  return `${sign}£${(Math.round(a / 100000) / 10).toFixed(1)}m`;
}

/** The commission that 250px stands for: the largest of the biggest month and (when shown) the biggest target and break-even. */
export function chartScale(months: ForwardMonthRow[], showTarget: boolean): number {
  let max = 0;
  for (const m of months) {
    max = Math.max(max, m.commission);
    if (showTarget && m.target !== null) max = Math.max(max, m.target);
    if (showTarget && m.breakEven !== null) max = Math.max(max, m.breakEven);
  }
  return max;
}

export function isBelowTarget(m: ForwardMonthRow): boolean {
  return m.target !== null && m.commission < m.target;
}

export function isBelowBreakEven(m: ForwardMonthRow): boolean {
  return m.breakEven !== null && m.commission < m.breakEven;
}

export interface BarModel {
  month: string;
  /** "Jan" */
  label: string;
  /** "£6.4k" */
  short: string;
  aria: string;
  selected: boolean;
  belowTarget: boolean;
  belowBreakEven: boolean;
  /** The one pill this bar carries: the more serious wins (below break-even over below target). */
  pill: "break-even" | "target" | null;
  /** Total bar height in px. */
  height: number;
  /** Light part (balance not yet paid), px. */
  unpaidHeight: number;
  /** Gold part (balance paid), px. */
  paidHeight: number;
  /** Distance of the white target line from the bottom, px; null when hidden or no target. */
  targetLine: number | null;
  /** Distance of the dashed break-even line from the bottom, px; null when hidden or no break-even. */
  breakEvenLine: number | null;
}

export interface ChartModel {
  bars: BarModel[];
  anyBelow: boolean;
  footnote: string | null;
}

export function buildChart(months: ForwardMonthRow[], selectedIndex: number, showTarget: boolean): ChartModel {
  const scale = chartScale(months, showTarget);
  const px = (v: number) => (scale > 0 ? Math.round((Math.max(0, v) / scale) * BAR_AREA_PX) : 0);

  const bars = months.map((m, i): BarModel => {
    const height = px(m.commission);
    const share = m.commission > 0 ? Math.min(1, Math.max(0, m.commissionPaid / m.commission)) : 0;
    const paidHeight = Math.round(height * share);
    return {
      month: m.month,
      label: monthShort(m.month),
      short: shortMoney(m.commission),
      aria: `${monthYear(m.month)}: ${gbp(m.commission)} commission from ${plural(m.bookings, "booking")}`,
      selected: i === selectedIndex,
      belowTarget: showTarget && isBelowTarget(m),
      belowBreakEven: showTarget && isBelowBreakEven(m),
      pill: showTarget && isBelowBreakEven(m) ? "break-even" : showTarget && isBelowTarget(m) ? "target" : null,
      height,
      paidHeight,
      unpaidHeight: height - paidHeight,
      targetLine: showTarget && m.target !== null ? px(m.target) : null,
      breakEvenLine: showTarget && m.breakEven !== null ? px(m.breakEven) : null,
    };
  });

  const anyBelow = bars.some((b) => b.pill !== null);
  return { bars, anyBelow, footnote: showTarget ? footnoteFor(months, bars) : null };
}

/** The legend under the chart; each part appears only when it applies, and nothing when neither is set. */
function footnoteFor(months: ForwardMonthRow[], bars: BarModel[]): string | null {
  const lines: string[] = [];
  if (months.some((m) => m.target !== null)) lines.push("White line: company target.");
  if (months.some((m) => m.breakEven !== null)) lines.push("Red dashed line: break-even.");
  if (lines.length === 0) return null;
  const breakEvenPill = bars.some((b) => b.pill === "break-even");
  const targetPill = bars.some((b) => b.pill === "target");
  if (breakEvenPill && targetPill) lines.push("Months marked BREAK-EVEN are below it; TARGET are short of target.");
  else if (breakEvenPill) lines.push("Months marked BREAK-EVEN are below it.");
  else if (targetPill) lines.push("Months marked TARGET are short of target.");
  return lines.join(" ");
}
