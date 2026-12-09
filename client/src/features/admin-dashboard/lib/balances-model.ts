import type { NotPaidByDeparture } from "@/features/departures";
import { plural } from "./money";

export type BalanceTone = "red" | "amber" | "blue" | "slate";

export interface BalanceRow {
  key: keyof Omit<NotPaidByDeparture, "total">;
  label: string;
  sub: string;
  count: number;
  tone: BalanceTone;
}

export interface BalancesModel {
  subtitle: string;
  rows: BalanceRow[];
  ariaLabel: string;
  buttonLabel: string;
}

/**
 * The four rows of "Balances to collect": bookings not marked fully paid that are on or past their final-balance
 * date (the server applies the operator's 14/16 week rule). Counts only; no amounts or due dates.
 */
export function buildBalances(n: NotPaidByDeparture, monthName: string): BalancesModel {
  const defs: Array<{ key: BalanceRow["key"]; label: string; tone: BalanceTone }> = [
    { key: "within7Days", label: "Leaving in the next 7 days", tone: "red" },
    { key: "days8to14", label: "Leaving in 8 to 14 days", tone: "amber" },
    { key: "laterThisMonth", label: "Leaving later this month", tone: "blue" },
    { key: "afterThisMonth", label: `Leaving after ${monthName}`, tone: "slate" },
  ];
  const rows = defs.map((d): BalanceRow => ({ ...d, count: n[d.key], sub: plural(n[d.key], "booking") }));
  return {
    subtitle: `${plural(n.total, "booking")} past their final balance date, not marked fully paid`,
    rows,
    ariaLabel: rows.map((r) => `${r.label.charAt(0).toLowerCase()}${r.label.slice(1)} ${r.sub}`).join(", "),
    buttonLabel: n.within7Days > 0 ? `Chase the ${n.within7Days} leaving in the next 7 days` : "Open balances list",
  };
}
