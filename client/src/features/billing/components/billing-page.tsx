import { useEffect, useMemo, useRef, useState } from "react";
import { PageLoading } from "@/features/organization/components/agency/PageLoading";
import { requestErrorMessage } from "@/lib/request-error";
import { useStripeReturn } from "../api/use-stripe-return";
import { useBillingOverview, useBillingPlans, useBillingUsage } from "../api/use-billing-queries";
import type { BillingReporter, PlanChangeInput } from "../types";
import { BillingDetailsForm } from "./billing-details-form";
import { InvoiceModal, type InvoiceModalTarget } from "./invoice-modal";
import { InvoicesCard } from "./invoices-card";
import { PastDueBanner } from "./past-due-banner";
import { PauseCancelPanel } from "./pause-cancel-panel";
import { PaymentMethodsCard } from "./payment-methods-card";
import { PlanCard } from "./plan-card";
import { PlanChooser } from "./plan-chooser";
import { PromoCreditCard } from "./promo-credit-card";
import { UsagePanel } from "./usage-panel";

interface Notice {
  tone: "ok" | "error";
  text: string;
}

/** The agency Billing page: plan, usage, invoices, how you pay, and the owner's self-serve changes. */
export function BillingPage() {
  const overviewQuery = useBillingOverview();
  const usageQuery = useBillingUsage();
  const [chooser, setChooser] = useState<{ startWith: PlanChangeInput | null } | null>(null);
  const plansQuery = useBillingPlans(chooser !== null);
  const [modal, setModal] = useState<InvoiceModalTarget | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLDivElement | null>(null);

  const report = useMemo<BillingReporter>(
    () => ({ success: (text) => setNotice({ tone: "ok", text }), failure: (text) => setNotice({ tone: "error", text }) }),
    [],
  );
  useStripeReturn(report);

  // A result shown at the top of a long page is easy to miss from a button further down.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [notice]);

  if (overviewQuery.isLoading) return <PageLoading />;
  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <div role="alert" className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 font-semibold text-[#B91C1C]" data-testid="text-billing-error">
        {requestErrorMessage(overviewQuery.error, "We couldn’t load your billing. Please try again.")}
      </div>
    );
  }
  const overview = overviewQuery.data;
  const stripe = overview.billingMode === "stripe";

  return (
    <div className="flex flex-col gap-[22px]" data-testid="page-agency-billing">
      <div>
        <div className="text-[13px] text-[#4B5563]">Settings</div>
        <h1 className="mb-0 mt-0.5 text-[28px] font-semibold">Billing</h1>
        <p className="mb-0 mt-1 text-[#4B5563]">Your Travana plan, what you’re using, how you pay and every invoice.</p>
      </div>

      {notice ? (
        <div
          ref={noticeRef}
          role={notice.tone === "ok" ? "status" : "alert"}
          className={
            notice.tone === "ok"
              ? "rounded-[12px] border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 font-semibold text-[#047857]"
              : "rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 font-semibold text-[#B91C1C]"
          }
          data-testid={notice.tone === "ok" ? "text-billing-message" : "text-billing-problem"}
        >
          {notice.text}
        </div>
      ) : null}
      <PastDueBanner overview={overview} />

      <div className="flex flex-wrap items-stretch gap-5">
        <PlanCard
          overview={overview}
          report={report}
          onShowPlans={() => setChooser({ startWith: null })}
          onPreviewUpcoming={() => setModal({ kind: "upcoming" })}
          onChangeCycle={(interval) => {
            if (overview.plan) setChooser({ startWith: { planCode: overview.plan.code, interval } });
          }}
        />
        <UsagePanel rows={usageQuery.data?.rows ?? []} />
      </div>

      {chooser ? (
        <PlanChooser
          key={chooser.startWith ? `${chooser.startWith.planCode}-${chooser.startWith.interval}` : "all"}
          plans={plansQuery.data}
          loading={plansQuery.isLoading}
          overview={overview}
          report={report}
          startWith={chooser.startWith}
          onClose={() => setChooser(null)}
        />
      ) : null}

      <div className="flex flex-wrap items-start gap-5">
        <InvoicesCard onView={(id) => setModal({ kind: "invoice", id })} onMessage={report.success} />
        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-5">
          <PaymentMethodsCard overview={overview} report={report} />
          <BillingDetailsForm overview={overview} report={report} />
          <PromoCreditCard overview={overview} report={report} />
          {stripe ? <PauseCancelPanel overview={overview} report={report} /> : null}
        </div>
      </div>

      {modal ? <InvoiceModal target={modal} overview={overview} report={report} onClose={() => setModal(null)} /> : null}
    </div>
  );
}
