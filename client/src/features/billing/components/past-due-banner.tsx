import { billingNotice, type BillingNotice } from "../lib/billing-notice";
import type { BillingOverview } from "../types";

const TONES: Record<BillingNotice["tone"], string> = {
  red: "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
  amber: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
  grey: "border-[#E3E8EF] bg-[#F1F4F8] text-[#374151]",
};

/** One status line above the plan card: managed by Travana, not configured, past due, on hold or paused. */
export function PastDueBanner({ overview }: { overview: BillingOverview }) {
  const notice = billingNotice(overview);
  if (!notice) return null;
  return (
    <div role="status" data-testid={notice.testId} className={`rounded-[12px] border px-4 py-3 font-semibold ${TONES[notice.tone]}`}>
      {notice.text}
    </div>
  );
}
