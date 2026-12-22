import { Link } from "wouter";
import { USAGE_BAR_COLOURS, formatCount, usageBarPercent, usageTone } from "../lib/billing-format";
import type { BillingUsageRow } from "../types";

function note(row: BillingUsageRow): { text: string; colour: string } {
  const tone = usageTone(row.used, row.limit);
  if (row.limit === null) return { text: "No limit on your plan", colour: "#4B5563" };
  if (row.key === "users") {
    const free = row.limit - row.used;
    return free > 0 ? { text: `${free} seat${free === 1 ? "" : "s"} free`, colour: "#4B5563" } : { text: "All seats in use", colour: "#B45309" };
  }
  if (tone === "over") return { text: `${formatCount(row.used - row.limit)} over your allowance so far`, colour: "#B91C1C" };
  return { text: "Within your allowance", colour: "#4B5563" };
}

/** "This month's usage": only the rows Travana counts (Users, WhatsApp messages, Texts). */
export function UsagePanel({ rows }: { rows: BillingUsageRow[] }) {
  return (
    <section aria-labelledby="billing-usage-heading" data-testid="card-billing-usage" className="flex min-w-0 flex-[1_1_360px] flex-col gap-3 rounded-[24px] border border-[#E3E8EF] bg-white p-[22px]">
      <div className="flex items-baseline justify-between">
        <h2 id="billing-usage-heading" className="m-0 text-[17px] font-semibold">This month’s usage</h2>
        <Link href="/agency/usage" className="inline-flex min-h-[32px] items-center text-[12px] font-semibold" data-testid="link-billing-full-usage">
          See full usage ›
        </Link>
      </div>
      {rows.map((row) => {
        const n = note(row);
        const tone = usageTone(row.used, row.limit);
        return (
          <div key={row.key} data-testid={`row-billing-usage-${row.key}`}>
            <div className="flex justify-between gap-2 text-[13px]">
              <span>{row.label}</span>
              <b className="font-semibold" data-testid={`text-billing-usage-${row.key}`}>
                {row.limit === null ? formatCount(row.used) : `${formatCount(row.used)} of ${formatCount(row.limit)}`}
              </b>
            </div>
            <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#F1F4F8]">
              <span
                className="block h-full rounded-full"
                style={{ width: `${usageBarPercent(row.used, row.limit)}%`, background: USAGE_BAR_COLOURS[tone] }}
              />
            </span>
            <div className="mt-[3px] text-[11px]" style={{ color: n.colour }}>{n.text}</div>
          </div>
        );
      })}
    </section>
  );
}
