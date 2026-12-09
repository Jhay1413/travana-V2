import { gbp } from "@/lib/money";
import type { ForwardMonthRow } from "../types";
import { monthYear, windowLabel } from "./dates";
import { growthOnLastYear, signedPct } from "./growth";

export interface MonthTableRow {
  month: string;
  full: string;
  window: string;
  bookings: string;
  sales: string;
  value: string;
  vs: string;
  vsTone: "up" | "down" | "na";
  selected: boolean;
}

export function buildMonthTable(months: ForwardMonthRow[], selectedIndex: number): MonthTableRow[] {
  return months.map((m, i) => {
    const growth = growthOnLastYear(m.commission, m.lastYearCommission);
    return {
      month: m.month,
      full: monthYear(m.month),
      window: windowLabel(m.travelFrom, m.travelTo),
      bookings: String(m.bookings),
      sales: gbp(m.sales),
      value: gbp(m.commission),
      vs: growth ? signedPct(growth) : "n/a",
      vsTone: growth ? growth.tone : "na",
      selected: i === selectedIndex,
    };
  });
}
