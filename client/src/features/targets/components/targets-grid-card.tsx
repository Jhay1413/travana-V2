import { cn } from "@/lib/utils";
import type { GridRow, TargetMetric } from "../types";
import { MONTH_FULL, MONTH_SHORT, METRIC_LABEL, METRICS } from "../lib/grid-format";
import { COMPANY_KEY, buildGroups, buildRowModel, type BarTone, type CellModel, type GridClock, type GridMode, type GridView } from "../lib/grid-model";
import { CARD, FOCUS, GROUP, SegButton } from "./seg-button";
import { PendingPill } from "./shared/pending-pill";

export const BOOKINGS_BASIS = "Bookings targets are worked out from each profit target and that person's own average profit per booking over the last 12 months.";
const COLUMNS = "grid grid-cols-[190px_repeat(12,minmax(0,1fr))_110px_56px] gap-1";
const GOLD = "linear-gradient(90deg, #FCD34D, #F59E0B)";
const SHORT = "#94A3B8";
const LIVE = "#2D4262";
const BAR_BG: Record<BarTone, string> = { gold: GOLD, short: SHORT, live: LIVE };

/** Display order: Company (everything, value "all"), Shops, Agents, Homeworkers. */
const VIEWS: ReadonlyArray<{ value: GridView; label: string }> = [
  { value: "all", label: "Company" },
  { value: "shop", label: "Shops" },
  { value: "agent", label: "Agents" },
  { value: "homeworker", label: "Homeworkers" },
];

interface GridCardProps {
  rows: readonly GridRow[];
  year: number;
  mode: GridMode;
  clock: GridClock;
  view: GridView;
  onView: (view: GridView) => void;
  metric: TargetMetric;
  onMetric: (metric: TargetMetric) => void;
  selectedKey: string | null;
  onEdit: (row: GridRow) => void;
}

function Cell({ rowKey, cell }: { rowKey: string; cell: CellModel }) {
  return (
    <div
      role="cell"
      title={cell.title}
      className="flex min-h-[44px] flex-col items-center justify-center gap-[7px] px-1.5 py-2"
      data-testid={`targets-cell-${rowKey}-${cell.month + 1}`}
    >
      <span className={cn("whitespace-nowrap text-[13px] font-medium", cell.muted ? "text-[#4B5563]" : "text-[#1F2937]")}>{cell.top}</span>
      {cell.srText && <span className="sr-only">{cell.srText}</span>}
      {cell.bar ? (
        <span aria-hidden="true" className="block h-1 w-full max-w-[64px] overflow-hidden rounded-full bg-[#EEF1F5]">
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.max(0, Math.min(100, Math.round(cell.bar.pct)))}%`, background: BAR_BG[cell.bar.tone] }}
          />
        </span>
      ) : (
        <span aria-hidden="true" className="block h-1" />
      )}
    </div>
  );
}

export function TargetsGridCard({ rows, year, mode, clock, view, onView, metric, onMetric, selectedKey, onEdit }: GridCardProps) {
  const groups = buildGroups(rows, view);
  const label = METRIC_LABEL[metric];
  const sub =
    mode === "actual"
      ? `${label} each month. The thin line is progress to that month’s target: hover a figure to see the target. Months to come show their target.`
      : `${label} targets planned for ${year}. Click Edit on a row to change one.`;
  const legend =
    mode === "actual"
      ? [
          { bg: GOLD, label: "Target hit" },
          { bg: SHORT, label: "Short of target" },
          { bg: LIVE, label: `${MONTH_FULL[clock.monthIndex]} so far` },
        ]
      : [];

  return (
    <section aria-labelledby="bymonth" className={CARD} data-testid="targets-grid">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <h2 id="bymonth" className="m-0 text-[18px] font-semibold">
            Targets by month
          </h2>
          <p className="mt-0.5 text-[#4B5563]" data-testid="targets-grid-sub">
            {sub}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <div role="group" aria-label="Show" className={GROUP}>
            {VIEWS.map((v) => (
              <SegButton key={v.value} on={view === v.value} onClick={() => onView(v.value)} testId={`targets-view-${v.value}`}>
                {v.label}
              </SegButton>
            ))}
          </div>
          <div role="group" aria-label="Measure" className={GROUP}>
            {METRICS.map((m) => (
              <SegButton key={m} on={metric === m} onClick={() => onMetric(m)} testId={`targets-measure-${m}`}>
                {METRIC_LABEL[m]}
              </SegButton>
            ))}
          </div>
        </div>
      </div>
      {metric === "bookings" && (
        <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid="targets-bookings-basis">
          {BOOKINGS_BASIS}
        </p>
      )}
      {legend.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-3.5 text-[12px] text-[#4B5563]" data-testid="targets-legend">
          {legend.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="h-1 w-[22px] rounded-full" style={{ background: l.bg }} />
              {l.label}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3.5 overflow-x-auto">
        <div role="table" aria-label="Targets by month" className="min-w-[1080px]">
          <div role="row" className={cn(COLUMNS, "pb-1.5 text-[12px] text-[#4B5563]")}>
            <span role="columnheader" className="px-1.5 py-1">
              Name
            </span>
            {MONTH_SHORT.map((m, i) => (
              <span
                key={m}
                role="columnheader"
                className={cn("py-1 text-center", mode === "actual" && i === clock.monthIndex && "font-semibold text-[#1F2D44]")}
              >
                {m}
              </span>
            ))}
            <span role="columnheader" className="px-1.5 py-1 text-right">
              Year
            </span>
            <span role="columnheader" className="px-1.5 py-1">
              <span className="sr-only">Edit</span>
            </span>
          </div>
          {groups.map((g) => (
            <div key={g.kind} role="rowgroup" data-testid={`targets-group-${g.kind}`}>
              <div role="row" className="flex items-baseline justify-between px-1.5 pb-1.5 pt-[18px]">
                <span role="rowheader" className="text-[11px] font-semibold tracking-[.14em] text-[#4B5563]">
                  {g.label}
                </span>
                <span className="text-[12px] text-[#4B5563]">{g.note}</span>
              </div>
              {g.rows.map((row) => {
                const model = buildRowModel(row, rows, metric, mode, clock);
                return (
                  <div
                    key={row.key}
                    role="row"
                    className={cn(COLUMNS, "items-center border-t border-[#F1F4F8] py-1", selectedKey === row.key && "bg-[#FFFBEB]")}
                    data-testid={`targets-row-${row.key}`}
                  >
                    <div role="rowheader" className="min-w-0 p-1.5">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <b className="block overflow-hidden text-ellipsis whitespace-nowrap font-semibold">{model.name}</b>
                        {row.pending && <PendingPill testId={`targets-pending-${row.key}`} />}
                      </span>
                      <span className="text-[12px] text-[#4B5563]">{model.sub}</span>
                    </div>
                    {model.cells.map((c) => (
                      <Cell key={c.month} rowKey={row.key} cell={c} />
                    ))}
                    <div role="cell" title={model.year.title} className="flex flex-col items-end justify-center px-1.5 py-1" data-testid={`targets-yearcell-${row.key}`}>
                      <span className="whitespace-nowrap font-bold">{model.year.top}</span>
                      <span className="whitespace-nowrap text-[11px] text-[#4B5563]">{model.year.bottom}</span>
                    </div>
                    <div role="cell" className="flex items-center justify-center">
                      {row.key !== COMPANY_KEY && (
                      <a
                        href="#set"
                        onClick={(e) => {
                          e.preventDefault();
                          onEdit(row);
                        }}
                        aria-label={`Edit ${model.name} targets`}
                        className={cn("px-1.5 py-2.5 text-[13px] font-semibold text-[#B45309] hover:text-[#92400E]", FOCUS)}
                        data-testid={`targets-edit-${row.key}`}
                      >
                        Edit
                      </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
