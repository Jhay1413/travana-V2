import type { TripBar } from "@shared/trip-explorer/trip-explorer.contract";
import { CHART_TITLES, barPercents, formatBarValue, type ChartName } from "../../lib/trip-summary";
import { statusColours } from "../../lib/trip-status";
import type { TripExplorerModel } from "../../state/use-trip-explorer";
import { EmptyState, ErrorState, LoadingState } from "../layout-states";
import { CARD } from "../styles";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";

const DEFAULT_FILL = "linear-gradient(90deg, #FCD34D, #F59E0B)";

function Chart({ name, bars }: { name: ChartName; bars: readonly TripBar[] }) {
  const widths = barPercents(bars);
  return (
    <section aria-label={CHART_TITLES[name]} className={cn(CARD, "p-[18px]")} data-testid={`chart-trip-${name}`}>
      <h2 className="mb-3 mt-0 text-[15px] font-semibold">{CHART_TITLES[name]}</h2>
      {bars.length === 0 && <p className="m-0 text-xs text-[#4B5563]">Nothing to show yet.</p>}
      {bars.map((bar, index) => (
        <div key={bar.key} className="grid grid-cols-[120px_minmax(0,1fr)_80px] items-center gap-2.5 py-[5px] text-xs">
          <span className="truncate">{bar.label}</span>
          <span className="block h-3 overflow-hidden rounded-md bg-[#F1F4F8]">
            <span
              className="block h-full rounded-md"
              style={{ width: `${widths[index]}%`, background: name === "status" ? statusColours(bar.key)[1] : DEFAULT_FILL }}
            />
          </span>
          <b className="text-right font-semibold">{formatBarValue(name, bar.value)}</b>
        </div>
      ))}
    </section>
  );
}

/** Four bar charts over the whole filtered set. "Profit by agent" is hidden for people who only see their own work. */
export function ChartsLayout({ model }: { model: TripExplorerModel }) {
  const { summaryQuery, showAgents } = model;
  const charts = summaryQuery.data?.charts;
  if (!charts) {
    if (summaryQuery.isError) return <ErrorState message={requestErrorMessage(summaryQuery.error, "The charts could not be loaded.")} onRetry={() => void summaryQuery.refetch()} />;
    return <LoadingState label="Loading charts…" />;
  }
  if ((summaryQuery.data?.totals.count ?? 0) === 0) return <EmptyState />;
  return (
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      <Chart name="status" bars={charts.countByStatus} />
      {showAgents && <Chart name="agent" bars={charts.profitByAgent} />}
      <Chart name="month" bars={charts.priceByTravelMonth} />
      <Chart name="destination" bars={charts.priceByDestination} />
    </div>
  );
}
