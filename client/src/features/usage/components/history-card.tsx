import { USAGE_METRICS, USAGE_MONTHS_BACK } from "@shared/usage/usage.contract";
import { requestErrorMessage } from "@/lib/request-error";
import { useUsageMonths } from "../api/use-usage-queries";
import * as view from "../lib/usage-view";
import { CARD } from "./classes";

const GRID = "grid grid-cols-[110px_repeat(4,minmax(0,1fr))_100px] gap-2.5 px-1";

export function HistoryCard({ currentMonth }: { currentMonth: string }) {
  const history = useUsageMonths(USAGE_MONTHS_BACK);
  return (
    <section aria-labelledby="usage-history-title" className={CARD}>
      <h2 id="usage-history-title" className="m-0 text-[18px] font-semibold">
        Last 6 months
      </h2>
      <p className="m-0 mb-2.5 mt-0.5 text-[13px] text-[#4B5563]">
        Used against allowance. Red means you went over your allowance. Measured against today’s allowances.
      </p>
      {history.isError ? (
        <p role="alert" className="m-0 text-[13px] text-[#B91C1C]">
          {requestErrorMessage(history.error, "The history couldn't be loaded.")}
        </p>
      ) : !history.data ? (
        <p className="m-0 text-[13px] text-[#4B5563]">Loading...</p>
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Usage history" className="min-w-[640px]">
            <div role="row" className={`${GRID} py-1.5 text-[12px] text-[#4B5563]`}>
              <span role="columnheader">Month</span>
              <span role="columnheader">WhatsApp</span>
              <span role="columnheader">Texts</span>
              <span role="columnheader">Social posts</span>
              <span role="columnheader">Scrapes</span>
              <span role="columnheader" className="text-right">
                Estimated extra
              </span>
            </div>
            {history.data.months.map((h) => (
              <div key={h.month} role="row" className={`${GRID} items-center border-t border-[#F1F4F8] py-2.5`} data-testid="usage-history-row" data-month={h.month}>
                <span role="cell" className="font-semibold">
                  {view.historyMonthLabel(h.month, currentMonth)}
                </span>
                {USAGE_METRICS.map((metric) => {
                  const cell = view.historyCell(h.metrics[metric]);
                  return (
                    <span
                      key={metric}
                      role="cell"
                      className="text-[13px]"
                      style={{ color: cell.color, fontWeight: cell.weight }}
                      data-testid={`usage-history-${metric}`}
                      data-over={h.metrics[metric].over}
                    >
                      {cell.text}
                    </span>
                  );
                })}
                <span role="cell" className="text-right text-[13px] font-semibold">
                  {view.historyExtra(h.extraPence)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
