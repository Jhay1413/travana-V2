import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { useCancelPendingChange } from "../api/use-billing-mutations";
import { formatDay, formatDayMonth, formatGbp, formatMonthYear, formatPlanPrice, freeMonths, paymentKind, yearlySavingsCents } from "../lib/billing-format";
import { controlGate } from "../lib/control-gate";
import type { BillingOverview, BillingReporter } from "../types";

interface PlanCardProps {
  overview: BillingOverview;
  report: BillingReporter;
  onShowPlans: () => void;
  onPreviewUpcoming: () => void;
  /** The owner pressed Pay monthly / Pay yearly: open the confirm step for the same plan on the other cycle. */
  onChangeCycle: (interval: "month" | "year") => void;
}

function Fact({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }) {
  return (
    <div className="rounded-[14px] border border-white/[.12] bg-white/[.07] p-[14px]" data-testid={testId}>
      <div className="text-[12px] text-[#CBD5E1]">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold">{value}</div>
      <div className="text-[11px] text-[#CBD5E1]">{sub}</div>
    </div>
  );
}

function nextPaymentFact(o: BillingOverview): { value: string; sub: string } {
  if (o.billingMode !== "stripe") return { value: "None", sub: "Managed by Travana" };
  if (o.status === "paused") return { value: "Paused", sub: o.pausedUntil ? `Restarts ${formatDayMonth(o.pausedUntil)}` : "" };
  if (o.cancelAtPeriodEnd) return { value: "None", sub: o.currentPeriodEnd ? `Plan ends ${formatDay(o.currentPeriodEnd)}` : "Plan is ending" };
  if (!o.nextPayment) return { value: "-", sub: "" };
  const by = o.paymentMethod ? ` by ${paymentKind(o.paymentMethod.type)}` : "";
  return { value: formatGbp(o.nextPayment.amountCents), sub: o.nextPayment.date ? `On ${formatDayMonth(o.nextPayment.date)}${by}` : by.trim() };
}

/** The navy plan card: plan name, price, three facts, the pay cycle switch and the Change plan buttons. */
export function PlanCard({ overview: o, report, onShowPlans, onPreviewUpcoming, onChangeCycle }: PlanCardProps) {
  const plan = o.plan;
  const gate = controlGate(o);
  const cancelPending = useCancelPendingChange();
  const dropPending = () =>
    cancelPending.mutate(undefined, {
      onSuccess: () => report.success("The scheduled plan change was canceled. You stay on your current plan."),
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t cancel the plan change. Please try again.")),
    });
  const stripe = o.billingMode === "stripe";
  const yearly = stripe && plan?.interval === "year";
  const price = plan ? (yearly && plan.priceCentsYearly !== null ? plan.priceCentsYearly : plan.priceCentsMonthly) : 0;
  const months = plan ? freeMonths(plan.priceCentsMonthly, plan.priceCentsYearly) : 0;
  const hasYearly = !!plan && plan.priceCentsYearly !== null;
  const savings = plan ? yearlySavingsCents(plan.priceCentsMonthly, plan.priceCentsYearly) : 0;
  const next = nextPaymentFact(o);
  const seatsFree = o.seats.limit === null ? null : Math.max(0, o.seats.limit - o.seats.used);

  const line = [plan?.tagline, o.memberSince ? `since ${formatMonthYear(o.memberSince)}` : null].filter(Boolean).join(" · ");
  const note = o.pendingChange
    ? `Changes to ${o.pendingChange.planName}${o.pendingChange.effectiveAt ? ` on ${formatDay(o.pendingChange.effectiveAt)}` : " at renewal"}.`
    : o.cancelAtPeriodEnd && o.currentPeriodEnd
      ? `Your plan ends on ${formatDay(o.currentPeriodEnd)}.`
      : yearly && savings > 0
        ? `Paying yearly saves ${formatGbp(savings)} on the plan.`
        : "";

  const segment = (on: boolean) =>
    cn(
      "min-h-[40px] rounded-[10px] border-0 px-[14px] text-[13px] font-semibold",
      on ? "bg-[#F59E0B] text-[#1F2D44]" : "bg-transparent text-white",
    );

  return (
    <section
      aria-labelledby="billing-plan-heading"
      data-testid="card-billing-plan"
      className="flex min-w-0 flex-[1.5_1_560px] flex-col gap-[18px] rounded-[24px] p-[26px_28px] text-white"
      style={{
        background:
          "radial-gradient(700px 300px at 90% -30%, rgba(251,191,36,.35), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-[14px]">
        <div>
          <div className="text-[12px] font-semibold tracking-[.16em] text-[#FBBF24]">YOUR PLAN</div>
          <h2 id="billing-plan-heading" className="mt-1.5 text-[28px] font-semibold" data-testid="text-billing-plan-name">
            {plan ? `Travana ${plan.name}` : "No plan"}
            {o.status === "paused" ? " (paused)" : ""}
          </h2>
          <div className="mt-0.5 text-[#CBD5E1]" data-testid="text-billing-plan-line">{line}</div>
        </div>
        <div className="text-right">
          {stripe && plan ? (
            <>
              <div
                className="bg-clip-text text-[36px] font-bold leading-none text-transparent"
                style={{ backgroundImage: "linear-gradient(90deg, #FDE68A, #F59E0B)" }}
                data-testid="text-billing-plan-price"
              >
                {formatPlanPrice(price)}
              </div>
              <div className="mt-1 text-[12px] text-[#CBD5E1]">
                {yearly ? `a year + VAT${months > 0 ? `, ${months} month${months === 1 ? "" : "s"} free` : ""}` : "a month + VAT"}
              </div>
            </>
          ) : (
            <div className="text-[14px] font-semibold text-[#FDE68A]" data-testid="text-billing-managed">Managed by Travana</div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Fact label="Next payment" value={next.value} sub={next.sub} testId="fact-billing-next-payment" />
        <Fact
          label="Users"
          value={o.seats.limit === null ? `${o.seats.used}` : `${o.seats.used} of ${o.seats.limit}`}
          sub={seatsFree === null ? "No seat limit" : seatsFree === 0 ? "No seats free" : `${seatsFree} seat${seatsFree === 1 ? "" : "s"} free`}
          testId="fact-billing-users"
        />
        <Fact
          label="Spent this year"
          value={formatGbp(o.spent.totalCents)}
          sub={`${o.spent.invoiceCount} invoice${o.spent.invoiceCount === 1 ? "" : "s"}${o.spent.invoiceCount > 0 ? (o.spent.allPaid ? ", all paid" : ", some unpaid") : ""}`}
          testId="fact-billing-spent"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {stripe && hasYearly && o.hasSubscription ? (
          <div role="group" aria-label="Pay" className="flex gap-1 rounded-[12px] bg-white/[.08] p-1">
            <button
              type="button"
              aria-pressed={!yearly}
              className={segment(!yearly)}
              data-testid="button-billing-cycle-month"
              disabled={gate.disabled}
              title={gate.title}
              onClick={yearly ? () => onChangeCycle("month") : undefined}
            >
              Pay monthly
            </button>
            <button
              type="button"
              aria-pressed={yearly}
              className={segment(yearly)}
              data-testid="button-billing-cycle-year"
              disabled={gate.disabled}
              title={gate.title}
              onClick={!yearly ? () => onChangeCycle("year") : undefined}
            >
              {months > 0 ? `Pay yearly, ${months} month${months === 1 ? "" : "s"} free` : "Pay yearly"}
            </button>
          </div>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onShowPlans}
            className="h-11 rounded-[12px] border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44]"
            data-testid="button-billing-change-plan"
          >
            Change plan
          </button>
          {stripe && o.nextPayment ? (
            <button
              type="button"
              onClick={onPreviewUpcoming}
              className="h-11 rounded-[12px] border border-white/30 bg-transparent px-4 font-semibold text-white"
              data-testid="button-billing-preview-invoice"
            >
              Preview next invoice
            </button>
          ) : null}
        </div>
      </div>
      {note ? (
        <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#FDE68A]">
          <span data-testid="text-billing-plan-note">{note}</span>
          {o.pendingChange ? (
            <button
              type="button"
              onClick={dropPending}
              disabled={gate.disabled || cancelPending.isPending}
              title={gate.title}
              data-testid="button-billing-cancel-pending"
              className="min-h-[32px] rounded-[10px] border border-white/30 bg-transparent px-3 text-[12px] font-semibold text-white disabled:opacity-60"
            >
              Cancel change
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
