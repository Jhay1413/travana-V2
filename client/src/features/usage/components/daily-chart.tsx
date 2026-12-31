import * as view from "../lib/usage-view";
import type { UsageMetricMonth, UsageMonthView } from "../types";
import { CARD } from "./classes";

/** The chosen metric's running total, day by day, against its allowance. */
export function DailyChart({ data, metric }: { data: UsageMonthView; metric: UsageMetricMonth }) {
  const style = view.METRIC_STYLE[metric.metric];
  const { hasFigures, note } = view.breakdownState(data.month, data.breakdownFrom, metric);
  const chart = view.chartModel(metric, data);
  const columns = { gridTemplateColumns: `repeat(${data.daysInMonth}, minmax(0, 1fr))` };
  const stripes = `repeating-linear-gradient(45deg, ${style.tint}, ${style.tint} 3px, #fff 3px, #fff 6px)`;
  const allowanceWords = metric.allowance === null ? "" : ` against an allowance of ${view.formatNumber(metric.allowance)}`;

  return (
    <section aria-labelledby="usage-daily-title" className={CARD} data-testid="usage-daily-chart">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h2 id="usage-daily-title" className="m-0 text-[18px] font-semibold" data-testid="usage-daily-title">
            {metric.label}, day by day
          </h2>
          <p className="m-0 mt-0.5 text-[13px] text-[#4B5563]">
            {data.isCurrentMonth
              ? `Running total for ${view.monthName(data.month)}. Striped bars show where this pace takes you.`
              : `Running total for ${view.monthLabel(data.month)}.`}
          </p>
        </div>
        <div className="flex gap-3.5 text-[12px] text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-[3px] w-[18px] rounded-[2px] bg-[#1F2D44]" />
            Running total
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0 w-[18px] border-t-2 border-dashed border-[#B91C1C]" />
            Allowance
          </span>
        </div>
      </div>
      {hasFigures ? (
        <>
          <div
            role="img"
            aria-label={`${metric.label} running total for ${view.monthLabel(data.month)}${allowanceWords}`}
            className="relative mt-4 grid h-[220px] items-end gap-[3px] border-b border-[#E3E8EF]"
            style={columns}
          >
            {chart.allowanceLine !== null ? (
              <span
                aria-hidden
                className="pointer-events-none absolute left-0 right-0 z-[1] border-t-2 border-dashed border-[#B91C1C]"
                style={{ bottom: `${chart.allowanceLine}%` }}
              />
            ) : null}
            {chart.bars.map((bar) => (
              <span key={bar.day} title={bar.tip} className="flex h-full items-end">
                <span
                  className="block w-full rounded-t-[3px]"
                  style={{
                    height: `${bar.height}%`,
                    ...(bar.projected
                      ? { background: stripes, border: `1px dashed ${style.color}` }
                      : { background: bar.over ? "#EF4444" : style.color }),
                  }}
                />
              </span>
            ))}
          </div>
          <div className="mt-1 grid gap-[3px]" style={columns}>
            {chart.bars.map((bar) => (
              <span key={bar.day} className="text-center text-[9px] text-[#4B5563]">
                {bar.label}
              </span>
            ))}
          </div>
        </>
      ) : null}
      {note ? (
        <p className="m-0 mt-3 text-[13px] text-[#4B5563]" data-testid="usage-breakdown-note">
          {note}
        </p>
      ) : null}
    </section>
  );
}
