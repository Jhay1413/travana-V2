import { ChevronLeft, ChevronRight } from "lucide-react";
import { FOCUS } from "./classes";

interface UsageHeaderProps {
  monthLabel: string;
  monthSub: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

const ARROW = `grid h-10 w-10 cursor-pointer place-items-center rounded-[10px] border-0 bg-[#F1F4F8] disabled:cursor-default ${FOCUS}`;

export function UsageHeader({ monthLabel, monthSub, canGoBack, canGoForward, onPrevious, onNext }: UsageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="text-[13px] text-[#4B5563]">Settings</div>
        <h1 className="m-0 mt-0.5 text-[28px] font-semibold">Monthly usage</h1>
        <p className="m-0 mt-1 text-[#4B5563]">
          What you’ve used against your plan’s allowance for WhatsApp, texts, social posts and scrapes.
        </p>
      </div>
      <div className="flex items-center gap-1.5 rounded-[14px] border border-[#E3E8EF] bg-white p-[5px]">
        <button type="button" onClick={onPrevious} disabled={!canGoBack} aria-label="Previous month" className={ARROW} data-testid="usage-month-prev">
          <ChevronLeft aria-hidden className="h-4 w-4 text-[#1F2937]" strokeWidth={2.4} />
        </button>
        <div className="min-w-[150px] text-center">
          <b className="font-semibold" data-testid="usage-month-label">
            {monthLabel}
          </b>
          <div className="text-[11px] text-[#4B5563]" data-testid="usage-month-sub">
            {monthSub}
          </div>
        </div>
        <button type="button" onClick={onNext} disabled={!canGoForward} aria-label="Next month" className={ARROW} data-testid="usage-month-next">
          <ChevronRight aria-hidden className="h-4 w-4 text-[#1F2937]" strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
