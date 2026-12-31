import * as view from "../lib/usage-view";
import type { UsageMetric } from "../types";
import { CARD } from "./classes";

export function TipsCard({ metric }: { metric: UsageMetric }) {
  return (
    <section aria-labelledby="usage-tips-title" className={`${CARD} flex flex-col gap-1`} data-testid="usage-tips">
      <h2 id="usage-tips-title" className="m-0 mb-1.5 text-[17px] font-semibold">
        Ways to use less {view.METRIC_STYLE[metric].short}
      </h2>
      {view.TIPS[metric].map((tip, i) => (
        <div key={tip} className="flex items-start gap-2.5 border-t border-[#F1F4F8] py-[9px] text-[13px] leading-[1.5]">
          <span aria-hidden className="grid h-[22px] w-[22px] flex-none place-items-center rounded-full bg-[#FEF3C7] text-[12px] font-bold text-[#B45309]">
            {i + 1}
          </span>
          <span>{tip}</span>
        </div>
      ))}
    </section>
  );
}
