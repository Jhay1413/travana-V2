import type { TripBar, TripKind, TripTotals } from "@shared/trip-explorer/trip-explorer.contract";
import { gbp, gbpShort } from "./trip-format";

export type SectionKey = TripKind | "all";

export const SECTIONS: Array<{ key: SectionKey; label: string; dot: string }> = [
  { key: "all", label: "Everything", dot: "#2D4262" },
  { key: "enquiry", label: "Enquiries", dot: "#3B82F6" },
  { key: "quote", label: "Quotes", dot: "#F59E0B" },
  { key: "booking", label: "Bookings", dot: "#10B981" },
];

/** The small line under a section's count: enquiries carry budgets, everything else carries profit. */
export function sectionSub(key: SectionKey, totals: TripTotals | undefined): string {
  if (!totals) return "—";
  if (key === "enquiry") return `${gbp(totals.price)} in budgets`;
  return `${gbp(totals.price)} · ${gbp(totals.profit)} profit`;
}

export function glanceItems(totals: TripTotals | undefined): Array<{ key: string; label: string; value: string }> {
  const t = totals;
  return [
    { key: "results", label: "Results", value: t ? String(t.count) : "—" },
    { key: "price", label: "Total price", value: gbp(t?.price) },
    { key: "profit", label: "Total profit", value: gbp(t?.profit) },
    { key: "average", label: "Average price", value: t && t.pricedCount > 0 ? gbp(t.price / t.pricedCount) : "—" },
    { key: "guests", label: "Guests", value: t ? String(t.guests) : "—" },
  ];
}

/** Bar width as a whole percentage of the biggest bar (never below 0). */
export function barPercents(bars: readonly TripBar[]): number[] {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return bars.map((b) => Math.max(0, Math.round((b.value / max) * 100)));
}

export type ChartName = "status" | "agent" | "month" | "destination";

export const CHART_TITLES: Record<ChartName, string> = {
  status: "How many, by status",
  agent: "Profit by agent",
  month: "Holiday value by travel month",
  destination: "Top destinations by value",
};

export function formatBarValue(chart: ChartName, value: number): string {
  if (chart === "status") return String(value);
  if (chart === "agent") return gbp(value);
  return gbpShort(value);
}

export { clampPage, pageCount, pageText } from "@/lib/paging";

/** Margin of the whole filtered set. Only meaningful when every row can carry profit, so enquiries blank it. */
export function footMargin(kind: SectionKey, totals: TripTotals | undefined): string {
  if (!totals || kind === "enquiry" || kind === "all" || totals.price <= 0) return "";
  return `${((totals.profit / totals.price) * 100).toFixed(1)}%`;
}
