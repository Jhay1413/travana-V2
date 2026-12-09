import type { TargetMetric } from "../types";

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export const METRICS: readonly TargetMetric[] = ["profit", "bookings"];
export const METRIC_LABEL: Record<TargetMetric, string> = { profit: "Profit", bookings: "Bookings" };

export const sum = (a: readonly number[]): number => a.reduce((s, x) => s + x, 0);

/** "£12,345". */
export function money(n: number): string {
  return "£" + Math.round(n).toLocaleString("en-GB");
}

/** Short figure for a grid cell: "£1.5k", "£640", "215" or "—" when there is none. */
export function fmt(n: number | null, metric: TargetMetric): string {
  if (n == null) return "—";
  if (metric === "bookings") return String(Math.round(n));
  return n >= 1000 ? "£" + (n / 1000).toFixed(1) + "k" : "£" + Math.round(n);
}

/** Full figure: "£12,345" or "215 bookings". */
export function full(n: number, metric: TargetMetric): string {
  return metric === "bookings" ? Math.round(n) + " bookings" : money(n);
}

/** "1 agent" / "2 agents". */
export function countOf(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? "" : "s"}`;
}
