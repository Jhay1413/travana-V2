import { Link } from "wouter";
import { BILLING_PATH } from "@/features/billing";
import { requestErrorMessage } from "@/lib/request-error";
import { usePlanFit } from "../api/use-usage-queries";
import * as view from "../lib/usage-view";
import { FOCUS } from "./classes";

function Figure({ label, value, sub, className }: { label: string; value: string; sub: string; className: string }) {
  return (
    <div className={`rounded-[12px] border px-3.5 py-3 ${className}`}>
      <div className="text-[12px] text-[#4B5563]">{label}</div>
      <div className="mt-0.5 text-[20px] font-bold">{value}</div>
      <div className="text-[11px] text-[#4B5563]">{sub}</div>
    </div>
  );
}

export function PlanFitCard() {
  const fit = usePlanFit();
  return (
    <section aria-labelledby="usage-fit-title" className="flex flex-col gap-3 rounded-[20px] border border-[#FDE68A] bg-white p-[22px]">
      <h2 id="usage-fit-title" className="m-0 text-[17px] font-semibold">
        Is your plan the right size?
      </h2>
      <p className="m-0 text-[13px] leading-[1.5] text-[#4B5563]">
        Anything over your allowance is shown here as an estimate at your plan’s price per extra. Travana doesn’t bill extras yet. If you go
        over every month, a bigger plan can work out cheaper.
      </p>
      {fit.isError ? (
        <p role="alert" className="m-0 text-[13px] text-[#B91C1C]">
          {requestErrorMessage(fit.error, "The plan comparison couldn't be loaded.")}
        </p>
      ) : !fit.data ? (
        <p className="m-0 text-[13px] text-[#4B5563]">Loading...</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <Figure
              label="Extra this month, at this pace"
              value={view.formatPounds(fit.data.extraThisMonthAtPacePence)}
              sub="Estimate only, not billed"
              className="border-[#FDE68A] bg-[#FFFBEB]"
            />
            <Figure
              label="Average estimated extra a month"
              value={view.formatPounds(fit.data.averageExtraLast6Pence)}
              sub="Over the last 6 months"
              className="border-[#E3E8EF] bg-[#F8FAFC]"
            />
          </div>
          <div className="text-[13px] font-semibold" style={{ color: view.verdictColor(fit.data.verdict.kind) }} data-testid="usage-fit-verdict">
            {fit.data.verdict.text}
          </div>
        </>
      )}
      <Link
        href={BILLING_PATH}
        className={`flex h-11 items-center justify-center rounded-[12px] bg-[#F59E0B] font-bold text-[#1F2D44] no-underline ${FOCUS}`}
        data-testid="link-usage-compare-plans"
      >
        Compare plans in Billing
      </Link>
    </section>
  );
}
