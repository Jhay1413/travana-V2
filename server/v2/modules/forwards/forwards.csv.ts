import { guardFormula, quoteCell } from "../tour-operator/tour-operator-csv";
import type { ForwardsOverview } from "./forwards.types";

export const FORWARDS_CSV_HEADERS = [
  "Paid in",
  "Departures from",
  "Departures to",
  "Bookings",
  "Holiday value",
  "Commission",
  "Balance paid commission",
  "Balance not paid commission",
  "Break-even",
  "Target",
  "Same month last year",
] as const;

const money = (n: number): string => n.toFixed(2);
const optMoney = (n: number | null): string => (n === null ? "" : money(n));

/** UTF-8 with BOM, CRLF, RFC 4180 quoting, formula-injection guard on every cell. One row per month, then a Total row. */
export function buildForwardsCsv(data: ForwardsOverview): string {
  const lines: string[][] = [[...FORWARDS_CSV_HEADERS]];
  let sales = 0;
  for (const m of data.months) {
    sales += Math.round(m.sales * 100);
    lines.push([
      m.month,
      m.travelFrom,
      m.travelTo,
      String(m.bookings),
      money(m.sales),
      money(m.commission),
      money(m.commissionPaid),
      money(m.commissionUnpaid),
      optMoney(m.breakEven),
      optMoney(m.target),
      optMoney(m.lastYearCommission),
    ]);
  }
  lines.push([
    "Total",
    "",
    "",
    String(data.next12.bookings),
    money(sales / 100),
    money(data.next12.commission),
    money(data.balances.commissionPaid),
    money(data.balances.commissionUnpaid),
    "",
    "",
    optMoney(data.next12.lastYearCommission),
  ]);
  const body = lines.map((cells) => cells.map((c) => quoteCell(guardFormula(c))).join(",")).join("\r\n");
  return `\uFEFF${body}\r\n`;
}
