import type { ChecklistStep } from "@shared/booking-checklist";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { STEP_CAPTION, STEP_DOT_CLASS, STEP_SUB_CLASS, stepButtons, stepDotState, stepStateText, type StepButton } from "@/features/client/lib/booking-checklist-view";

interface BookingChecklistStepsProps {
  bookingId: string;
  steps: ChecklistStep[];
  readOnly: boolean;
  /** A write on this booking is in flight: every button waits. */
  busy: boolean;
  onGoToDetails: () => void;
  onAction: (button: StepButton) => void;
}

/** The five checklist rows: dot, label, what is known, what a tick updates, and the buttons for staff who can edit. */
export function BookingChecklistSteps({ bookingId, steps, readOnly, busy, onGoToDetails, onAction }: BookingChecklistStepsProps) {
  return (
    <div data-testid={`booking-steps-${bookingId}`}>
      <div className="mb-1.5 text-[13px] font-semibold">Checklist</div>
      {steps.map((step, i) => {
        const state = stepDotState(step);
        const buttons = stepButtons(step, readOnly);
        return (
          <div
            key={step.key}
            className="flex items-start gap-2.5 border-t border-[#F1F4F8] py-2.5 dark:border-border"
            data-testid={`booking-step-${bookingId}-${step.key}`}
            data-done={step.done ? "true" : "false"}
            data-source={step.source ?? "none"}
            data-next={step.isNext ? "true" : "false"}
          >
            <span aria-hidden="true" className={cn("grid h-7 w-7 flex-none place-items-center rounded-full text-[12px] font-bold", STEP_DOT_CLASS[state])}>
              {step.done ? "✓" : String(i + 1)}
            </span>
            <div className="min-w-0 flex-1">
              <b className="text-[13px] font-semibold">{step.label}</b>
              <span className="sr-only">{stepStateText(state)}</span>
              <div className={cn("break-words text-[12px]", STEP_SUB_CLASS[state])} data-testid={`booking-step-sub-${bookingId}-${step.key}`}>
                {step.sub}
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B7280]">{STEP_CAPTION}</div>
            </div>
            {buttons.length > 0 && (
              <div className="flex max-w-[210px] flex-wrap justify-end gap-1">
                {buttons.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    disabled={b.disabled || (busy && !b.goToDetails)}
                    onClick={() => (b.goToDetails ? onGoToDetails() : onAction(b))}
                    data-testid={`booking-step-action-${bookingId}-${step.key}-${b.id}`}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1 rounded-[10px] px-2.5 text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
                      b.primary ? "border-0 bg-[#F59E0B] text-[#111827] hover:bg-[#E08F00]" : "border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8FAFC] dark:bg-card dark:text-foreground",
                    )}
                  >
                    {busy && !b.goToDetails && b.primary && !b.disabled && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                    {b.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
