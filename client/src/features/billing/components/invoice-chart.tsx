import { barHeightPx, formatGbp, monthlyTotals } from "../lib/billing-format";
import type { BillingInvoiceListItem } from "../types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Twelve bars, one per month of the year, scaled to the biggest month. */
export function InvoiceChart({ invoices, year }: { invoices: BillingInvoiceListItem[]; year: number }) {
  const totals = monthlyTotals(invoices, year);
  const max = Math.max(...totals);
  return (
    <div
      role="img"
      aria-label={`Monthly invoice totals for ${year}`}
      data-testid="chart-billing-invoices"
      className="mb-1 mt-[18px] grid h-[90px] items-end gap-1.5"
      style={{ gridTemplateColumns: "repeat(12, minmax(0, 1fr))" }}
    >
      {totals.map((value, i) => (
        <span key={MONTHS[i]} className="flex h-full flex-col items-center justify-end gap-1">
          <span
            className="block w-full max-w-[30px] rounded-[6px_6px_2px_2px]"
            title={value > 0 ? formatGbp(value) : undefined}
            style={
              value > 0
                ? { height: barHeightPx(value, max), background: "linear-gradient(180deg, #FCD34D, #F59E0B)" }
                : { height: 4, background: "#E3E8EF", borderRadius: 2 }
            }
          />
          <span className="text-[10px] text-[#4B5563]">{MONTHS[i]}</span>
        </span>
      ))}
    </div>
  );
}
