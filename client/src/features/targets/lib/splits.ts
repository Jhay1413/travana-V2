import type { GridRow, TargetMetric } from "../types";
import { sum } from "./grid-format";

/** How a year target is spread across the months (the mock's fixed seasonal weights, they sum to 12). */
export const SEASON_WEIGHTS = [1.25, 1.15, 1.05, 0.95, 0.9, 0.85, 0.8, 0.85, 0.95, 1.05, 1.1, 1.1] as const;
export type SplitMode = "seasonal" | "even" | "last";

/** Rounds each share, then puts the rounding remainder in December. Never lets a month go negative. */
function spread(total: number, shares: readonly number[], shareSum: number): number[] {
  const exact = shares.map((s) => (total * s) / shareSum);
  let months = exact.map((x) => Math.round(x));
  months[11] += total - sum(months);
  if (months[11] < 0) {
    months = exact.map((x) => Math.floor(x));
    months[11] += total - sum(months);
  }
  return months;
}

export function seasonalSplit(total: number): number[] {
  return spread(total, SEASON_WEIGHTS, 12);
}

export function evenSplit(total: number): number[] {
  return spread(total, SEASON_WEIGHTS.map(() => 1), 12);
}

/** Months in the same shape as `base`. A base with nothing in it falls back to the seasonal shape. */
export function shapedSplit(total: number, base: readonly number[]): number[] {
  const baseTotal = sum(base);
  return baseTotal > 0 ? spread(total, base, baseTotal) : seasonalSplit(total);
}

export function splitTotal(total: number, mode: SplitMode, base: readonly number[] | null): number[] {
  if (mode === "even") return evenSplit(total);
  if (mode === "last" && base) return shapedSplit(total, base);
  return seasonalSplit(total);
}

/**
 * The month shape for "Last year +10%": last year's actuals for this person and measure; if those are all
 * zero, last year's target months; if neither exists, null (the caller then uses the seasonal shape).
 */
export function lastYearShape(previous: GridRow | undefined, metric: TargetMetric): number[] | null {
  if (!previous) return null;
  const series = previous[metric];
  const actual = series.actual.map((x) => Math.max(0, x));
  if (sum(actual) > 0) return actual;
  if (series.target && sum(series.target) > 0) return series.target;
  return null;
}
