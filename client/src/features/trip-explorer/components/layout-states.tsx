import { CARD, FOCUS } from "./styles";
import { cn } from "@/lib/utils";

/** Shown while a layout's first data loads. */
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className={cn(CARD, "p-6 text-center text-[#4B5563]")} data-testid="state-trip-loading">
      {label}
    </div>
  );
}

export function EmptyState() {
  return (
    <p className={cn(CARD, "m-0 p-6 text-center text-[#4B5563]")} data-testid="state-trip-empty">
      Nothing matches these filters.
    </p>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#B91C1C]" data-testid="state-trip-error">
      <span className="font-semibold">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className={cn("min-h-9 cursor-pointer rounded-[10px] border border-[#FECACA] bg-white px-3 font-semibold text-[#B91C1C]", FOCUS)}
      >
        Try again
      </button>
    </div>
  );
}
