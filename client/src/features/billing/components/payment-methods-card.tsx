import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { useMakeDefaultMethod, useSetupPaymentMethod } from "../api/use-billing-mutations";
import { usePaymentMethods } from "../api/use-billing-queries";
import { methodBadge, paymentKind } from "../lib/billing-format";
import { controlGate } from "../lib/control-gate";
import type { BillingOverview, BillingPaymentMethodItem, BillingReporter, PaymentMethodSetupType } from "../types";

const BTN = "min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-[14px] text-[13px] font-semibold disabled:opacity-60";

/** "How you pay": the saved methods (label cached from Stripe), a way to pick the default and two ways to add one. */
export function PaymentMethodsCard({ overview, report }: { overview: BillingOverview; report: BillingReporter }) {
  const stripe = overview.billingMode === "stripe";
  const gate = controlGate(overview);
  const methodsQuery = usePaymentMethods(stripe && overview.configured);
  const setup = useSetupPaymentMethod();
  const makeDefault = useMakeDefaultMethod();

  // The saved list when Stripe gave one; otherwise just the default the account remembers.
  const listed: BillingPaymentMethodItem[] =
    methodsQuery.data && methodsQuery.data.length > 0
      ? methodsQuery.data
      : overview.paymentMethod
        ? [{ id: "", type: overview.paymentMethod.type, label: overview.paymentMethod.label, isDefault: true }]
        : [];

  const add = (type: PaymentMethodSetupType) =>
    setup.mutate(type, {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t open the payment page. Please try again.")),
    });

  const pick = (m: BillingPaymentMethodItem) =>
    makeDefault.mutate(m.id, {
      onSuccess: ({ label }) => report.success(`${label} is now how you pay.`),
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t change your payment method. Please try again.")),
    });

  return (
    <section aria-labelledby="billing-methods-heading" data-testid="card-billing-methods" className="flex flex-col gap-3 rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]">
      <h2 id="billing-methods-heading" className="m-0 text-[17px] font-semibold">How you pay</h2>
      {listed.length > 0 ? (
        listed.map((m) => (
          <div
            key={m.id || "default"}
            className={cn("flex items-center gap-3 rounded-[12px] border p-3", m.isDefault ? "border-[#A7F3D0]" : "border-[#E3E8EF]")}
            data-testid={m.isDefault ? "row-billing-method" : `row-billing-method-${m.id}`}
          >
            <span
              aria-hidden="true"
              className={cn("grid h-8 w-12 flex-none place-items-center rounded-[6px] text-[10px] font-extrabold text-white", m.type === "bacs_debit" ? "bg-[#047857]" : "bg-[#1A1F71]")}
            >
              {methodBadge(m.type, m.label)}
            </span>
            <div className="min-w-0 flex-1">
              <b className="font-semibold" data-testid={m.isDefault ? "text-billing-method-label" : `text-billing-method-label-${m.id}`}>{m.label}</b>
              <div className="text-[12px] text-[#4B5563]">{paymentKind(m.type) === "Direct Debit" ? "Direct Debit" : "Card"}</div>
            </div>
            {m.isDefault ? (
              <span className="rounded-full bg-[#D1FAE5] px-2.5 py-[3px] text-[11px] font-semibold text-[#047857]">Default</span>
            ) : (
              <button
                type="button"
                onClick={() => pick(m)}
                disabled={gate.disabled || makeDefault.isPending}
                title={gate.title}
                data-testid={`button-billing-make-default-${m.id}`}
                className="min-h-[36px] rounded-[10px] border border-[#CBD5E1] bg-white px-2.5 text-[12px] font-semibold disabled:opacity-60"
              >
                Make default
              </button>
            )}
          </div>
        ))
      ) : (
        <div className="rounded-[12px] border border-[#E3E8EF] p-3 text-[13px] text-[#4B5563]" data-testid="text-billing-no-method">
          {stripe ? "No payment method on file yet." : "Your plan is managed by Travana, so there is nothing to pay here."}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN} data-testid="button-billing-update-card" onClick={() => add("card")} disabled={gate.disabled || setup.isPending} title={gate.title}>
          Update card
        </button>
        <button type="button" className={BTN} data-testid="button-billing-direct-debit" onClick={() => add("bacs_debit")} disabled={gate.disabled || setup.isPending} title={gate.title}>
          Set up Direct Debit
        </button>
      </div>
      <p className="m-0 text-[11px] text-[#4B5563]">Card and bank details are taken on the payment provider’s secure page. Travana never stores them.</p>
    </section>
  );
}
