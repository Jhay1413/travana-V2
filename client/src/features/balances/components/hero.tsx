import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatLongDay } from "../lib/dates";
import { formatPence } from "../lib/money";
import { bulkButton, collectedText, heroSub } from "../lib/status";
import type { BalanceSummary } from "../types";
import { FOCUS } from "./classes";

interface HeroProps {
  summary: BalanceSummary;
  confirming: boolean;
  sending: boolean;
  onBulk: () => void;
  onCancelConfirm: () => void;
  /** Extra header actions under the bulk button (managers only). */
  extra?: ReactNode;
}

/** The navy banner: money still to come in, what was collected this month, and the bulk reminder button (two presses). */
export function Hero({ summary, confirming, sending, onBulk, onCancelConfirm, extra }: HeroProps) {
  const bulk = bulkButton({ eligible: summary.bulkEligibleCount, willSend: summary.bulkWillSendCount }, confirming);
  return (
    <div
      className="flex flex-wrap items-end justify-between gap-5 rounded-[20px] px-7 py-6 text-white"
      style={{ background: "linear-gradient(120deg, #0F1B2E, #2D4262)" }}
      data-testid="balances-hero"
    >
      <div>
        <div className="text-[13px] text-[#CBD5E1]" data-testid="text-balances-today">
          Balances · {formatLongDay(summary.today)}
        </div>
        <h1 className="m-0 mt-1 text-[28px] font-semibold">Money still to come in</h1>
        <div className="mt-2.5 flex flex-wrap items-baseline gap-3">
          <span className="text-[44px] font-bold leading-none text-[#FCD34D]" data-testid="text-balances-total">
            {formatPence(summary.totalOwingPence)}
          </span>
          <span className="text-[#E2E8F0]" data-testid="text-balances-total-sub">
            {heroSub(summary)}
          </span>
        </div>
      </div>
      <div className="flex flex-col items-end gap-2">
        <span className="text-[13px] text-[#CBD5E1]" data-testid="text-balances-collected">
          {collectedText(summary)}
        </span>
        <button
          type="button"
          onClick={onBulk}
          onBlur={onCancelConfirm}
          disabled={bulk.disabled || sending}
          data-testid="button-balances-bulk"
          data-confirming={bulk.confirming}
          className={cn(
            "min-h-[44px] rounded-[12px] border-0 px-4 text-[13px] font-bold",
            FOCUS,
            bulk.disabled || sending ? "cursor-default" : "cursor-pointer",
            bulk.confirming ? "bg-[#B91C1C] text-white" : bulk.disabled ? "bg-white/[.12] text-[#CBD5E1]" : "bg-[#F59E0B] text-[#1F2D44]",
          )}
        >
          {sending ? "Sending..." : bulk.label}
        </button>
        {extra}
      </div>
    </div>
  );
}
