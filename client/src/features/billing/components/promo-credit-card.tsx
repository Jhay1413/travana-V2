import { useState, type FormEvent } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useApplyPromo } from "../api/use-billing-mutations";
import { formatGbp } from "../lib/billing-format";
import { promoAppliedMessage } from "../lib/billing-messages";
import { controlGate } from "../lib/control-gate";
import type { BillingOverview, BillingReporter } from "../types";

/** Promo code box and the credit that comes off the next invoice (credit is read only: Travana adds it). */
export function PromoCreditCard({ overview, report }: { overview: BillingOverview; report: BillingReporter }) {
  const creditCents = overview.creditCents;
  const hasCredit = (creditCents ?? 0) > 0;
  const gate = controlGate(overview);
  const apply = useApplyPromo();
  const [code, setCode] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = code.trim();
    if (!typed) {
      report.failure("Type a code first.");
      return;
    }
    apply.mutate(typed, {
      onSuccess: ({ description }) => {
        setCode("");
        report.success(promoAppliedMessage(description));
      },
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t apply that code. Please try again.")),
    });
  };

  return (
    <section aria-labelledby="billing-promo-heading" data-testid="card-billing-promo" className="flex flex-col gap-2.5 rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]">
      <h2 id="billing-promo-heading" className="m-0 text-[17px] font-semibold">Promo code or credit</h2>
      <form onSubmit={submit} className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">Promo code</span>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            disabled={gate.disabled}
            title={gate.title}
            placeholder="Enter a code"
            data-testid="input-billing-promo"
            className="box-border h-[42px] w-full rounded-[10px] border border-[#CBD5E1] px-3 text-[14px] uppercase disabled:bg-[#F8FAFC]"
          />
        </label>
        <button
          type="submit"
          disabled={gate.disabled || apply.isPending}
          title={gate.title}
          className="h-[42px] rounded-[10px] border-0 bg-[#1F2D44] px-[14px] font-semibold text-white disabled:opacity-60"
          data-testid="button-billing-apply-promo"
        >
          Apply
        </button>
      </form>
      <div className="text-[12px]" style={{ color: hasCredit ? "#047857" : "#4B5563" }} data-testid="text-billing-credit">
        {hasCredit ? `${formatGbp(creditCents as number)} credit will come off your next invoice.` : "No credit on your account."}
      </div>
    </section>
  );
}
