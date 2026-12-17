import { Link } from "wouter";
import { balanceDrawerHref } from "@/lib/balance-links";
import { cn } from "@/lib/utils";
import { paymentDueLabel, paymentsSub } from "../lib/brief-format";
import type { BriefPayments } from "../types";

interface PaymentsCardProps {
  payments: BriefPayments;
  todayYmd: string;
}

/** "Record payment" opens the booking's drawer on the Balances page; nothing is ticked from here any more. */
export function PaymentsCard({ payments, todayYmd }: PaymentsCardProps) {
  return (
    <section className="rounded-[20px] border border-[#E3E8EF] bg-white p-4 xl:p-5" data-testid="brief-payments">
      <h2 className="text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">Payments to chase this week</h2>
      <p className="mb-3 mt-0.5 text-[12px] text-[#4B5563]" data-testid="brief-payments-sub">
        {paymentsSub(payments.overdue, payments.dueByWeekEnd, payments.weekEnd)}
      </p>
      {payments.rows.length === 0 ? (
        <p className="py-3 text-[13px] text-[#4B5563]" data-testid="brief-payments-empty">Nothing left to chase this week.</p>
      ) : (
        <ul className="divide-y divide-[#F1F4F8]">
          {payments.rows.map((r) => {
            const overdue = r.daysOverdue > 0;
            return (
              <li key={r.bookingId} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid={`brief-payment-${r.bookingId}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-[#1F2937]">{r.clientName}</span>
                    <span
                      className={cn(
                        "rounded-full px-3 py-[3px] text-[11px] font-semibold",
                        overdue ? "bg-[#FEE2E2] text-[#B91C1C]" : "bg-[#FEF3C7] text-[#92400E]",
                      )}
                      data-testid={`brief-payment-due-${r.bookingId}`}
                    >
                      {paymentDueLabel(r, todayYmd)}
                    </span>
                  </div>
                  <div className="text-[12px] text-[#4B5563]">
                    {[r.title, r.haysRef, r.agentName].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Link
                  href={balanceDrawerHref(r.bookingId)}
                  className="inline-flex h-8 items-center rounded-[8px] bg-[#10B981] px-4 text-[12px] font-semibold text-white no-underline transition hover:bg-[#059669]"
                  data-testid={`brief-paid-${r.bookingId}`}
                >
                  Record payment &rsaquo;
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
