import { Link } from "wouter";
import { BILLING_PATH } from "@/features/billing";
import * as view from "../lib/usage-view";
import type { UsageMonthView } from "../types";
import { CARD, FOCUS } from "./classes";

export function AllowanceCard({ data }: { data: UsageMonthView }) {
  return (
    <section aria-labelledby="usage-allowance-title" className={CARD}>
      <h2 id="usage-allowance-title" className="m-0 mb-2 text-[17px] font-semibold">
        Your allowance
      </h2>
      <p className="m-0 mb-2.5 text-[13px] text-[#4B5563]">{view.allowanceIntro(data.planName, data.metrics)}</p>
      {data.metrics.map((m) => {
        const row = view.allowanceRow(m);
        return (
          <div key={m.metric} className="flex justify-between gap-2.5 border-t border-[#F1F4F8] py-2 text-[13px]" data-testid="usage-allowance-row" data-metric={m.metric}>
            <span>{m.label}</span>
            <span>
              <b className="font-semibold">{row.allowance}</b>
              {row.price ? <span className="text-[#4B5563]"> · {row.price}</span> : null}
              {row.note ? <span className="text-[#4B5563]"> {row.note}</span> : null}
            </span>
          </div>
        );
      })}
      <Link href={BILLING_PATH} className={`mt-2.5 inline-flex min-h-[36px] items-center text-[13px] font-semibold ${FOCUS}`} data-testid="link-usage-change-plan">
        Change plan in Billing ›
      </Link>
    </section>
  );
}
