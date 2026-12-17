import { cn } from "@/lib/utils";
import { chaseButton } from "../lib/status";
import type { ReminderStage } from "../types";
import { FOCUS } from "./classes";

interface ChaseButtonProps {
  nextStage: ReminderStage | null;
  pending: boolean;
  onSend: (stage: ReminderStage) => void;
  testId: string;
  className?: string;
}

/** "Send 1st reminder" in green, "Send 2nd reminder" in amber, "Send final reminder" in red; red outline once all three went. */
export function ChaseButton({ nextStage, pending, onSend, testId, className }: ChaseButtonProps) {
  const b = chaseButton(nextStage);
  return (
    <button
      type="button"
      disabled={b.done || pending}
      onClick={() => {
        if (b.stage) onSend(b.stage);
      }}
      data-testid={testId}
      data-stage={b.stage ?? "done"}
      className={cn(
        "min-h-[38px] whitespace-nowrap rounded-[10px] px-3 text-[13px] font-semibold",
        FOCUS,
        b.done ? "cursor-default border border-[#FECACA]" : "cursor-pointer border-0",
        pending && "opacity-60",
        className,
      )}
      style={{ background: b.bg, color: b.fg }}
    >
      {pending ? "Sending..." : b.label}
    </button>
  );
}
