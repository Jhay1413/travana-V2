import { useEffect, useState } from "react";
import { normaliseHaysRef } from "@shared/booking-refs";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { checkedLine, costingsFigures, pounds, requestButtonState, useBookingIsellChecks, useRequestIsellCheck } from "@/features/isell-check";
import { IsellOverrideButton } from "./IsellOverrideButton";

const TONE_TEXT = { paid: "text-status-scheduled-fg", due: "text-qp-muted", overdue: "text-status-failed-fg" } as const;

/**
 * The iSell deposit and balance under "Total package cost" on a booking's Costings card, from the latest iSell check, with
 * the "Check iSell now" button. It reads the same query as the full iSell panel below (one request, one cache entry), and
 * shows nothing when the caller cannot read the booking's checks.
 */
export function IsellCostingsRows({ bookingId, haysRef }: { bookingId: string; haysRef: string | null | undefined }) {
  const { data } = useBookingIsellChecks(bookingId);
  const request = useRequestIsellCheck(bookingId);
  const { toast } = useToast();
  // Re-evaluated every 30 seconds so "Requested 3 min ago" ages and the button re-enables on its own.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!data) return null;

  const figures = data.latest ? costingsFigures(data.latest) : null;
  const button = requestButtonState({ hasHaysRef: normaliseHaysRef(haysRef ?? "") !== null, grokSetUp: data.grokSetUp, blockedMessage: data.requestBlock?.message ?? null, requests: data.requests, now });
  const busy = request.isPending;

  const press = () => {
    request.mutate(undefined, {
      onSuccess: () => toast({ title: "Check requested", description: "Travana will read this booking from iSell shortly. The result appears here." }),
      onError: (err) => toast({ title: "Couldn't request the check", description: (err as Error).message, variant: "destructive" }),
    });
  };

  return (
    <div className="mt-0.5 flex flex-col gap-1.5 text-xs" data-testid="costings-isell">
      {figures ? (
        <>
          <div className="flex justify-between gap-2.5" data-testid="costings-isell-deposit">
            <span className="min-w-0 text-qp-muted">
              {data.latest?.scope === "overview" ? "Paid so far (iSell)" : "Deposit paid (iSell)"}
              {figures.depositDetail ? <span className="block text-[11px]">{figures.depositDetail}</span> : null}
            </span>
            <b className="shrink-0 font-semibold tabular-nums">{figures.depositAmount}</b>
          </div>
          <div className="flex justify-between gap-2.5" data-testid="costings-isell-balance">
            <span className="min-w-0 text-qp-muted">
              Balance due (iSell)
              <span className={cn("block text-[11px] font-semibold", TONE_TEXT[figures.balanceStatus.tone])} data-testid="costings-isell-status">
                {figures.balanceStatus.text}
              </span>
              <span className="block text-[11px]">{figures.dueText}</span>
            </span>
            <b className="shrink-0 font-semibold tabular-nums">{figures.balanceAmount}</b>
          </div>
          {data.latest && data.latest.profitPence !== null ? (
            <>
              {data.latest.totalCostPence !== null ? (
                <div className="flex justify-between gap-2.5" data-testid="costings-isell-total">
                  <span className="min-w-0 text-qp-muted">Total cost (iSell)</span>
                  <b className="shrink-0 font-semibold tabular-nums">{pounds(data.latest.totalCostPence)}</b>
                </div>
              ) : null}
              <div className="flex justify-between gap-2.5" data-testid="costings-isell-profit">
                <span className="min-w-0 text-qp-muted">Profit (iSell)</span>
                <b className="shrink-0 font-semibold tabular-nums">{pounds(data.latest.profitPence)}</b>
              </div>
            </>
          ) : null}
        </>
      ) : null}
      {data.paidWarning ? (
        <p className="m-0 rounded-[8px] bg-[#FEF3C7] px-2 py-1 text-[11px] font-semibold text-[#92400E]" role="status" data-testid="costings-isell-paid-warning">
          {data.paidWarning.message}
        </p>
      ) : null}
      <IsellOverrideButton bookingId={bookingId} override={data.override} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-qp-muted" data-testid="costings-isell-checked">
          {checkedLine(data.latest, data.requests, now)}
        </span>
        <span title={button.tooltip ?? undefined} data-testid="costings-isell-button-wrap">
          <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" disabled={button.disabled || busy} onClick={press} data-testid="button-check-isell-now">
            {busy ? "Requesting…" : button.label}
          </Button>
        </span>
      </div>
    </div>
  );
}
