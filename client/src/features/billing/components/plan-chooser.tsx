import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { useChangePlan, usePreviewPlanChange, useStartCheckout } from "../api/use-billing-mutations";
import { formatCount, formatPlanPrice } from "../lib/billing-format";
import { planChangedMessage, planConfirmText } from "../lib/billing-messages";
import { CANCEL_PENDING_TITLE, planChangeGate } from "../lib/control-gate";
import type { BillingOverview, BillingReporter, PlanChangeInput, PublicPlan } from "../types";

interface PlanChooserProps {
  plans: PublicPlan[] | undefined;
  loading: boolean;
  overview: BillingOverview;
  report: BillingReporter;
  /** Open straight into the confirm step for this plan and cycle (the plan card's Pay monthly / Pay yearly). */
  startWith: PlanChangeInput | null;
  onClose: () => void;
}

function features(p: PublicPlan): string[] {
  return [
    p.seatLimit === null ? "Unlimited users" : `${formatCount(p.seatLimit)} user${p.seatLimit === 1 ? "" : "s"}`,
    p.branchLimit === null ? "Unlimited branches" : `${formatCount(p.branchLimit)} branch${p.branchLimit === 1 ? "" : "es"}`,
    ...(p.allowances.whatsappMonthly !== undefined ? [`${formatCount(p.allowances.whatsappMonthly)} WhatsApp messages a month`] : []),
    ...(p.allowances.smsMonthly !== undefined ? [`${formatCount(p.allowances.smsMonthly)} texts a month`] : []),
    ...(p.allowances.socialMonthly !== undefined ? [`${formatCount(p.allowances.socialMonthly)} social posts a month`] : []),
    ...(p.allowances.scrapeMonthly !== undefined ? [`${formatCount(p.allowances.scrapeMonthly)} deal scrapes a month`] : []),
  ];
}

/** A year of the plan in pence, to say whether a move goes up or down (same rule as the server). */
function annualCents(monthly: number, yearly: number | null, interval: "month" | "year"): number {
  return interval === "year" ? (yearly ?? monthly * 12) : monthly * 12;
}

/** The plans: choose one, read what it will cost and when, then confirm (or, with no plan yet, go to the payment page). */
export function PlanChooser({ plans, loading, overview, report, startWith, onClose }: PlanChooserProps) {
  const current = overview.plan;
  const stripe = overview.billingMode === "stripe";
  const gate = planChangeGate(overview);
  const currentInterval = stripe ? (current?.interval ?? "month") : "month";
  const [interval, setCycle] = useState<"month" | "year">(startWith?.interval ?? currentInterval);
  const [selection, setSelection] = useState<PlanChangeInput | null>(startWith);

  const preview = usePreviewPlanChange();
  const change = useChangePlan();
  const checkout = useStartCheckout();
  const busy = preview.isPending || change.isPending || checkout.isPending;

  const ask = (input: PlanChangeInput) => {
    setSelection(input);
    preview.mutate(input, {
      onError: (err) => {
        setSelection(null);
        report.failure(requestErrorMessage(err, "We couldn’t work out that change. Please try again."));
      },
    });
  };

  // Opened from the plan card's cycle switch: go straight to the confirm step once.
  const started = useRef(false);
  useEffect(() => {
    if (startWith && !started.current) {
      started.current = true;
      ask(startWith);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (p: PublicPlan) => {
    const input: PlanChangeInput = { planCode: p.code, interval };
    if (!overview.hasSubscription) {
      checkout.mutate(input, {
        onSuccess: ({ url }) => window.location.assign(url),
        onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t open the payment page. Please try again.")),
      });
      return;
    }
    ask(input);
  };

  const confirm = () => {
    if (!selection) return;
    change.mutate(selection, {
      onSuccess: (applied) => {
        report.success(planChangedMessage(applied));
        onClose();
      },
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t change your plan. Please try again.")),
    });
  };

  const cancelConfirm = () => {
    preview.reset();
    setSelection(null);
  };

  const toggle = (value: "month" | "year") =>
    cn(
      "min-h-[36px] rounded-[10px] border-0 px-3 text-[13px] font-semibold",
      interval === value ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]",
    );

  const shown = preview.data && selection && preview.data.planCode === selection.planCode && preview.data.interval === selection.interval ? preview.data : null;

  return (
    <section aria-labelledby="billing-plans-heading" data-testid="card-billing-plans" className="rounded-[20px] border border-[#FDE68A] bg-white p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id="billing-plans-heading" className="m-0 text-[18px] font-semibold">Plans</h2>
        <div className="flex flex-wrap items-center gap-2">
          {stripe ? (
            <div role="group" aria-label="Billing cycle" className="flex gap-1 rounded-[12px] bg-[#F1F4F8] p-1">
              <button type="button" aria-pressed={interval === "month"} onClick={() => { setCycle("month"); cancelConfirm(); }} className={toggle("month")} data-testid="button-billing-chooser-month">
                Monthly
              </button>
              <button type="button" aria-pressed={interval === "year"} onClick={() => { setCycle("year"); cancelConfirm(); }} className={toggle("year")} data-testid="button-billing-chooser-year">
                Yearly
              </button>
            </div>
          ) : null}
          <button type="button" onClick={onClose} className="min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-[14px] font-semibold" data-testid="button-billing-plans-close">
            Close
          </button>
        </div>
      </div>
      {gate.title === CANCEL_PENDING_TITLE ? (
        <div role="status" className="mt-3.5 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[13px] font-semibold text-[#92400E]" data-testid="text-billing-cancel-pending-block">
          {CANCEL_PENDING_TITLE}
        </div>
      ) : null}
      {loading || !plans ? (
        <div className="mt-3.5 text-[13px] text-[#4B5563]">Loading plans…</div>
      ) : (
        <div className="mt-3.5 grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          {plans.map((p) => {
            const isCurrent = current?.code === p.code && (!stripe || (overview.hasSubscription && currentInterval === interval));
            const sameCodeOtherCycle = current?.code === p.code && !isCurrent;
            const yearlyMissing = interval === "year" && p.priceCentsYearly === null;
            const showYearly = interval === "year" && p.priceCentsYearly !== null;
            const up = !!current && annualCents(p.priceCents, p.priceCentsYearly, interval) > annualCents(current.priceCentsMonthly, current.priceCentsYearly, currentInterval);
            const label = !overview.hasSubscription ? "Choose" : sameCodeOtherCycle ? `Pay ${interval === "year" ? "yearly" : "monthly"}` : up ? "Upgrade" : "Downgrade";
            return (
              <div
                key={p.code}
                data-testid={`plan-option-${p.code}`}
                className={cn("flex flex-col gap-2.5 rounded-[16px] bg-white p-[18px]", current?.code === p.code ? "border-2 border-[#10B981]" : "border border-[#E3E8EF]")}
              >
                <div className="flex items-center justify-between">
                  <b className="text-[16px] font-semibold">{p.name}</b>
                  {current?.code === p.code ? <span className="rounded-full bg-[#D1FAE5] px-2.5 py-[3px] text-[11px] font-semibold text-[#047857]">Your plan</span> : null}
                </div>
                <div className="text-[28px] font-bold">
                  {formatPlanPrice(showYearly ? (p.priceCentsYearly as number) : p.priceCents)}
                  <span className="text-[13px] font-medium text-[#4B5563]"> {showYearly ? "/year" : "/month"}</span>
                </div>
                {p.tagline ? <div className="text-[13px] text-[#374151]">{p.tagline}</div> : null}
                <ul className="m-0 list-disc pl-[18px] text-[13px] leading-[1.7] text-[#374151]">
                  {features(p).map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                {isCurrent ? (
                  <button type="button" disabled className="mt-auto h-11 cursor-default rounded-[12px] border border-[#E3E8EF] bg-[#F8FAFC] font-bold text-[#4B5563]" data-testid={`button-billing-plan-${p.code}`}>
                    Current plan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => choose(p)}
                    disabled={gate.disabled || busy || yearlyMissing}
                    title={gate.title ?? (yearlyMissing ? "This plan is not sold yearly" : undefined)}
                    className={cn("mt-auto h-11 rounded-[12px] font-bold disabled:opacity-60", up || !overview.hasSubscription ? "border-0 bg-[#F59E0B] text-[#1F2D44]" : "border border-[#CBD5E1] bg-white text-[#1F2937]")}
                    data-testid={`button-billing-plan-${p.code}`}
                  >
                    {label}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selection && preview.isPending ? (
        <div className="mt-3.5 text-[13px] text-[#4B5563]" data-testid="text-billing-plan-working">Working out what that costs…</div>
      ) : null}
      {shown ? (
        <div className="mt-3.5 flex flex-wrap items-center gap-2.5 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5" data-testid="box-billing-plan-confirm">
          <span className="min-w-0 flex-[1_1_300px] text-[13px]" data-testid="text-billing-plan-confirm">{planConfirmText(shown)}</span>
          {shown.blocked ? null : (
            <button
              type="button"
              onClick={confirm}
              disabled={change.isPending}
              className="h-11 rounded-[12px] border-0 bg-[#1F2D44] px-4 font-bold text-white disabled:opacity-60"
              data-testid="button-billing-plan-confirm"
            >
              Confirm change
            </button>
          )}
          <button type="button" onClick={cancelConfirm} className="h-11 rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 font-semibold" data-testid="button-billing-plan-confirm-cancel">
            Cancel
          </button>
        </div>
      ) : null}
    </section>
  );
}
