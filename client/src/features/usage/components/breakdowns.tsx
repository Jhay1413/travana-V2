import type { ReactNode } from "react";
import * as view from "../lib/usage-view";
import type { UsageMetricMonth, UsageMonthView } from "../types";

const PANEL = "min-w-0 flex-[1_1_300px] rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]";

function Panel({ id, title, note, empty, children }: { id: string; title: string; note: string | null; empty: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={PANEL}>
      <h2 id={id} className="m-0 mb-2.5 text-[16px] font-semibold">
        {title}
      </h2>
      {children}
      {note ? (
        <p className="m-0 mt-2 text-[13px] text-[#4B5563]" data-testid="usage-breakdown-note">
          {note}
        </p>
      ) : empty ? (
        <p className="m-0 text-[13px] text-[#4B5563]">Nothing recorded for this month.</p>
      ) : null}
    </section>
  );
}

/** What the chosen metric was used for, and who used it. */
export function Breakdowns({ data, metric }: { data: UsageMonthView; metric: UsageMetricMonth }) {
  const color = view.METRIC_STYLE[metric.metric].color;
  const { note } = view.breakdownState(data.month, data.breakdownFrom, metric);
  const maxType = Math.max(0, ...metric.byType.map((t) => t.count));
  const maxAgent = Math.max(0, ...metric.byAgent.map((a) => a.count));

  return (
    <div className="flex flex-wrap items-start gap-5">
      <Panel id="usage-types-title" title="What they were used for" note={note} empty={metric.byType.length === 0}>
        {metric.byType.map((t) => (
          <div key={t.type} className="py-2" data-testid="usage-type-row">
            <div className="flex justify-between gap-2 text-[13px]">
              <span>{t.label}</span>
              <b className="font-semibold">{view.formatNumber(t.count)}</b>
            </div>
            <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#F1F4F8]">
              <span className="block h-full rounded-full" style={{ width: `${view.shareWidth(t.count, maxType)}%`, background: color }} />
            </span>
          </div>
        ))}
      </Panel>
      <Panel id="usage-agents-title" title="Who used them" note={note} empty={metric.byAgent.length === 0}>
        {metric.byAgent.map((a, i) => (
          <div
            key={a.userId ?? a.name}
            className="grid grid-cols-[28px_minmax(0,1fr)_60px] items-center gap-2.5 py-[7px]"
            data-testid="usage-agent-row"
          >
            <span
              aria-hidden
              className="grid h-7 w-7 place-items-center rounded-full text-[11px] font-semibold text-white"
              style={{ background: view.AGENT_COLOURS[i % view.AGENT_COLOURS.length] }}
            >
              {view.initials(a.name)}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px]">{a.name}</span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#F1F4F8]">
                <span className="block h-full rounded-full" style={{ width: `${view.shareWidth(a.count, maxAgent)}%`, background: color }} />
              </span>
            </span>
            <b className="text-right text-[13px] font-semibold">{view.formatNumber(a.count)}</b>
          </div>
        ))}
      </Panel>
    </div>
  );
}
