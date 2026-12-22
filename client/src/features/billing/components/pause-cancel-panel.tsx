import { useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useCancelPlan, usePausePlan, useResumePlan, useUndoCancelPlan } from "../api/use-billing-mutations";
import { formatDayMonth } from "../lib/billing-format";
import { cancelScheduledMessage, pausedMessage } from "../lib/billing-messages";
import { controlGate } from "../lib/control-gate";
import type { BillingOverview, BillingReporter } from "../types";

const GHOST = "min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 font-semibold disabled:opacity-60";
const RED = "min-h-[40px] rounded-[10px] border-0 bg-[#B91C1C] px-3 font-semibold text-white disabled:opacity-60";

/**
 * "Need to stop for a while?" link and the pause / cancel choices. While paused the agency is locked (the owner can still
 * sign in, agents cannot), so the pause says so before it is confirmed.
 */
export function PauseCancelPanel({ overview, report }: { overview: BillingOverview; report: BillingReporter }) {
  const [open, setOpen] = useState(false);
  const [confirmingPause, setConfirmingPause] = useState(false);
  const gate = controlGate(overview);
  const pause = usePausePlan();
  const resume = useResumePlan();
  const cancel = useCancelPlan();
  const undo = useUndoCancelPlan();
  const busy = pause.isPending || resume.isPending || cancel.isPending || undo.isPending;

  const yearly = overview.plan?.interval === "year";
  const end = overview.currentPeriodEnd ? formatDayMonth(overview.currentPeriodEnd) : "the end of your billing period";
  const paused = overview.status === "paused";
  const ending = overview.cancelAtPeriodEnd;

  const fail = (fallback: string) => (err: unknown) => report.failure(requestErrorMessage(err, fallback));

  const doPause = () =>
    pause.mutate(undefined, {
      onSuccess: (r) => {
        setConfirmingPause(false);
        setOpen(false);
        report.success(pausedMessage(r));
      },
      onError: fail("We couldn’t pause your plan. Please try again."),
    });
  const doResume = () =>
    resume.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        report.success("Your plan is running again. Your team can sign in.");
      },
      onError: fail("We couldn’t resume your plan. Please try again."),
    });
  const doCancel = () =>
    cancel.mutate(undefined, {
      onSuccess: (r) => {
        setOpen(false);
        report.success(cancelScheduledMessage(r));
      },
      onError: fail("We couldn’t cancel your plan. Please try again."),
    });
  const doUndo = () =>
    undo.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        report.success("Your plan will carry on as normal. Nothing is ending.");
      },
      onError: fail("We couldn’t undo that. Please try again."),
    });

  return (
    <div className="px-1.5 text-[12px] text-[#4B5563]" data-testid="panel-billing-pause-cancel">
      {ending && !open ? (
        <div className="mb-2 flex flex-wrap items-center gap-2" data-testid="text-billing-ending">
          <span>Your plan ends on {end}.</span>
          <button type="button" onClick={doUndo} disabled={gate.disabled || busy} title={gate.title} className={GHOST} data-testid="button-billing-cancel-undo">
            Keep my plan
          </button>
        </div>
      ) : null}
      Need to stop for a while?{" "}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="min-h-[32px] cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[#B91C1C] underline"
        data-testid="button-billing-pause-cancel"
      >
        Pause or cancel your plan
      </button>
      {open ? (
        <div className="mt-2 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 leading-normal text-[#374151]" data-testid="text-billing-cancel-info">
          Your plan stays active until {end}. After that agents can’t sign in, but your clients, quotes and bookings are kept for 12 months.
          {yearly ? " A yearly plan runs to the end of the year you’ve paid for, and there are no refunds." : " There are no refunds for the month you’ve paid."}
          {confirmingPause ? (
            <div className="mt-2 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5" data-testid="box-billing-pause-confirm">
              While your plan is paused, agents can’t sign in. Only you can. Nothing is charged, nothing is lost, and everything restarts after 1 month. You can pause once every 12 months.
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={doPause} disabled={gate.disabled || busy} title={gate.title} className={GHOST} data-testid="button-billing-pause-confirm">
                  Yes, pause my plan
                </button>
                <button type="button" onClick={() => setConfirmingPause(false)} className={GHOST} data-testid="button-billing-pause-back">
                  Back
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {paused ? (
                <button type="button" onClick={doResume} disabled={gate.disabled || busy} title={gate.title} className={GHOST} data-testid="button-billing-resume">
                  Resume now
                </button>
              ) : (
                <button type="button" onClick={() => setConfirmingPause(true)} disabled={gate.disabled || busy || ending} title={gate.title ?? (ending ? "Keep your plan first if you’d rather pause" : undefined)} className={GHOST} data-testid="button-billing-pause">
                  Pause for 1 month instead
                </button>
              )}
              {ending ? (
                <button type="button" onClick={doUndo} disabled={gate.disabled || busy} title={gate.title} className={GHOST} data-testid="button-billing-cancel-undo-open">
                  Undo cancel
                </button>
              ) : (
                <button type="button" onClick={doCancel} disabled={gate.disabled || busy} title={gate.title} className={RED} data-testid="button-billing-cancel">
                  {yearly ? "Cancel at the end of the year" : "Cancel at the end of the month"}
                </button>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
