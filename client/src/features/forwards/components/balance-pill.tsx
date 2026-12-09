import { cn } from "@/lib/utils";

/** "Paid" (green) or "Not paid" (amber). Never an amount: nothing records money owed. */
export function BalancePill({ fullyPaid, testId }: { fullyPaid: boolean; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold",
        fullyPaid ? "bg-status-scheduled-bg text-status-scheduled-fg" : "bg-[#FEF3C7] text-[#92400E]",
      )}
    >
      {fullyPaid ? "Paid" : "Not paid"}
    </span>
  );
}
