import { cn } from "@/lib/utils";
import * as view from "../lib/usage-view";
import type { UsageMetric, UsageMonthView } from "../types";
import { FOCUS } from "./classes";

interface MetricCardsProps {
  data: UsageMonthView;
  selected: UsageMetric;
  onSelect: (metric: UsageMetric) => void;
}

/** The four allowance cards; picking one drives the chart, the breakdowns and the tips below. */
export function MetricCards({ data, selected, onSelect }: MetricCardsProps) {
  const pace = view.paceMarker(data);
  return (
    <div role="tablist" aria-label="Usage" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {data.metrics.map((m) => {
        const style = view.METRIC_STYLE[m.metric];
        const on = m.metric === selected;
        const pill = view.statusPill(m);
        const bar = view.progressBar(m.metric, m.used, m.allowance);
        const projection = view.projectionText(m, data);
        return (
          <button
            key={m.metric}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onSelect(m.metric)}
            className={cn(
              "flex cursor-pointer flex-col items-start rounded-[18px] bg-white p-[18px] text-left text-[#1F2937]",
              on ? "border-2 border-[#F59E0B] shadow-[0_8px_20px_rgba(245,158,11,0.14)]" : "border border-[#E3E8EF]",
              FOCUS,
            )}
            data-testid={`usage-card-${m.metric}`}
          >
            <span className="flex w-full items-center justify-between">
              <span className="inline-flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="grid h-8 w-8 place-items-center rounded-[10px] text-[14px] font-bold"
                  style={{ background: style.tint, color: style.color }}
                >
                  {style.glyph}
                </span>
                <b className="text-[15px] font-semibold">{m.label}</b>
              </span>
              {pill ? (
                <span
                  className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold"
                  style={{ background: pill.background, color: pill.color }}
                >
                  {pill.text}
                </span>
              ) : null}
            </span>
            <span className="mt-2.5 flex items-baseline gap-1.5">
              <span className="text-[32px] font-bold leading-none">{view.usedText(m.used)}</span>
              <span className="text-[13px] text-[#4B5563]">{view.allowanceText(m.allowance, m.allowanceSource)}</span>
            </span>
            <span className="relative mt-2.5 block h-2.5 w-full overflow-hidden rounded-full bg-[#F1F4F8]">
              {bar ? <span className="block h-full rounded-full" style={{ width: `${bar.width}%`, background: bar.color }} /> : null}
              {bar && pace !== null ? (
                <span className="absolute -bottom-[3px] -top-[3px] w-0.5 bg-[#1F2D44]" style={{ left: `${pace}%` }} />
              ) : null}
            </span>
            <span className="mt-2 flex w-full justify-between gap-2 text-[12px]">
              <span className="text-[#4B5563]">{view.leftText(m, data)}</span>
              <b className="font-semibold" style={{ color: projection.color }}>
                {projection.text}
              </b>
            </span>
            <span className="mt-0.5 text-left text-[11px] text-[#4B5563]">{view.costLine(m, data)}</span>
          </button>
        );
      })}
    </div>
  );
}
