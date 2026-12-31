import type { OverBanner as OverBannerModel } from "../lib/usage-view";
import type { UsageMetric } from "../types";
import { FOCUS } from "./classes";

export function OverBanner({ banner, onSee }: { banner: OverBannerModel; onSee: (metric: UsageMetric) => void }) {
  return (
    <div
      className="flex flex-wrap items-center gap-2.5 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 font-semibold text-[#92400E]"
      data-testid="usage-banner-over"
    >
      <span className="flex-[1_1_400px]">{banner.text}</span>
      <button
        type="button"
        onClick={() => onSee(banner.metric)}
        className={`min-h-[40px] cursor-pointer rounded-[10px] border-0 bg-[#1F2D44] px-3.5 font-semibold text-white ${FOCUS}`}
        data-testid="button-usage-banner-see"
      >
        {banner.button}
      </button>
    </div>
  );
}
