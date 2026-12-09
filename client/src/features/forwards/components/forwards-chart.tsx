import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ForwardMonthRow, ForwardsOverview } from "../types";
import { buildChart, type BarModel } from "../lib/chart";
import { buildCheckpoint, type FactTone } from "../lib/checkpoint";
import { SET_TARGETS_LABEL, TARGETS_PATH } from "../lib/steps";
import { FOCUS } from "./styles";
import { OverviewGate } from "./overview-gate";

const FACT_COLOUR: Record<FactTone, string> = {
  muted: "text-[#CBD5E1]",
  green: "text-[#6EE7B7]",
  gold: "text-[#FDE68A]",
  red: "text-[#FCA5A5]",
};

function barGlow(b: BarModel): string {
  if (b.selected) return "0 0 0 2px #FDE68A, 0 0 28px rgba(251,191,36,.55)";
  if (b.pill === "break-even") return "0 0 0 2px #FCA5A5";
  return b.pill === "target" ? "0 0 0 2px #F59E0B" : "none";
}

interface ChartProps {
  data: ForwardsOverview | undefined;
  isError: boolean;
  error: unknown;
  selectedIndex: number;
  onSelect: (index: number) => void;
  showTarget: boolean;
  onToggleTarget: () => void;
  onOpenMonth: (month: string) => void;
}

function ChartSkeleton() {
  return (
    <div className="mt-[22px] space-y-4">
      <Skeleton className="h-[300px] w-full rounded-[18px] bg-white/10" />
      <Skeleton className="h-[110px] w-full rounded-[18px] bg-white/10" />
    </div>
  );
}

function ChartBody({
  months,
  selectedIndex,
  onSelect,
  showTarget,
  onOpenMonth,
}: {
  months: ForwardMonthRow[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  showTarget: boolean;
  onOpenMonth: (month: string) => void;
}) {
  const chart = buildChart(months, selectedIndex, showTarget);
  const selectedRow = months[Math.min(selectedIndex, months.length - 1)];
  const checkpoint = selectedRow ? buildCheckpoint(selectedRow) : null;

  return (
    <>
      <div className="overflow-x-auto" data-testid="forwards-chart-scroll">
        <div className="min-w-[720px]">
          <div
            role="group"
            aria-label="Months"
            className="mt-[22px] grid h-[300px] grid-cols-12 items-end gap-2.5 border-b border-white/15 pb-1"
            data-testid="forwards-chart"
          >
            {chart.bars.map((b, i) => (
              <button
                key={b.month}
                type="button"
                onClick={() => onSelect(i)}
                aria-pressed={b.selected}
                aria-label={b.aria}
                data-testid={`bar-${b.month}`}
                className={cn("relative flex h-full cursor-pointer flex-col items-center justify-end gap-1.5 border-0 bg-transparent p-0 text-inherit", FOCUS)}
              >
                {b.pill === "break-even" && (
                  <span
                    className="rounded-full bg-[#FCA5A5] px-[7px] py-0.5 text-[10px] font-bold tracking-[.08em] text-[#1F2D44]"
                    data-testid={`bar-${b.month}-break-even-pill`}
                  >
                    BREAK-EVEN
                  </span>
                )}
                {b.pill === "target" && (
                  <span
                    className="rounded-full bg-[#F59E0B] px-[7px] py-0.5 text-[10px] font-bold tracking-[.08em] text-[#1F2D44]"
                    data-testid={`bar-${b.month}-target-pill`}
                  >
                    TARGET
                  </span>
                )}
                <span className={cn("whitespace-nowrap text-[12px] font-semibold", b.selected ? "text-[#FDE68A]" : "text-[#CBD5E1]")}>{b.short}</span>
                <span
                  className="relative flex w-full flex-col justify-end overflow-hidden rounded-[10px_10px_4px_4px]"
                  style={{ height: `${b.height}px`, boxShadow: barGlow(b) }}
                >
                  <span style={{ height: `${b.unpaidHeight}px`, background: "rgba(253,230,138,.45)" }} data-testid={`bar-${b.month}-unpaid`} />
                  <span style={{ height: `${b.paidHeight}px`, background: "linear-gradient(180deg, #FCD34D, #F59E0B)" }} data-testid={`bar-${b.month}-paid`} />
                </span>
                {b.targetLine !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute -left-[3px] -right-[3px] h-0.5 bg-white opacity-90"
                    style={{ bottom: `${b.targetLine}px` }}
                    data-testid={`bar-${b.month}-target-line`}
                  />
                )}
                {b.breakEvenLine !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute -left-[3px] -right-[3px] h-0 border-t-2 border-dashed border-[#FCA5A5]"
                    style={{ bottom: `${b.breakEvenLine}px` }}
                    data-testid={`bar-${b.month}-break-even-line`}
                  />
                )}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-12 gap-2.5">
            {chart.bars.map((b) => (
              <span key={b.month} className={cn("text-center text-[12px] font-semibold", b.selected || b.pill !== null ? "text-[#FDE68A]" : "text-[#94A3B8]")}>
                {b.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      {chart.footnote && (
        <p className="mt-2.5 text-[12px] text-[#CBD5E1]" data-testid="text-chart-footnote">
          {chart.footnote}
        </p>
      )}

      {checkpoint && selectedRow && (
        <div
          className="mt-[22px] grid grid-cols-1 gap-3.5 rounded-[18px] border border-[rgba(251,191,36,.3)] bg-white/[.06] p-5 sm:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.2fr)_repeat(5,minmax(0,1fr))]"
          data-testid="forwards-checkpoint"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 min-[1101px]:col-span-full">
            <h3 className="text-[20px] font-bold text-[#FDE68A]">Commission Checkpoint</h3>
            <button
              type="button"
              onClick={() => onOpenMonth(selectedRow.month)}
              className={cn(
                "h-10 cursor-pointer rounded-full border border-white/30 bg-transparent px-4 text-[13px] font-semibold text-white",
                FOCUS,
              )}
              data-testid="button-checkpoint-see-bookings"
            >
              See every booking
            </button>
          </div>
          <div data-testid="checkpoint-month">
            <div className="text-[12px] text-[#CBD5E1]">
              Month: <b className="font-semibold text-white">{checkpoint.month}</b>
            </div>
            <div className="mt-0.5 text-[20px] font-semibold" data-testid="checkpoint-total">
              {checkpoint.total}
            </div>
            <div className="text-[12px] text-[#CBD5E1]" data-testid="checkpoint-window">
              For holidays departing {checkpoint.window}
            </div>
          </div>
          {checkpoint.facts.map((f) => (
            <div key={f.key} data-testid={`checkpoint-${f.key}`}>
              <div className="text-[12px] text-[#CBD5E1]">{f.label}</div>
              <div className="mt-0.5 text-[20px] font-semibold" data-testid={`checkpoint-${f.key}-value`}>
                {f.value}
              </div>
              <div className={cn("text-[12px]", FACT_COLOUR[f.tone])} data-testid={`checkpoint-${f.key}-sub`}>
                {f.setTargetsLink ? (
                  <Link
                    href={TARGETS_PATH}
                    className="font-semibold text-[#FDE68A] underline"
                    data-testid={f.key === "breakEven" ? "link-checkpoint-set-break-even" : "link-checkpoint-set-targets"}
                  >
                    {SET_TARGETS_LABEL}
                  </Link>
                ) : (
                  f.sub
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function ForwardsChart({ data, isError, error, selectedIndex, onSelect, showTarget, onToggleTarget, onOpenMonth }: ChartProps) {
  return (
    <section
      aria-labelledby="forwards-chart-title"
      className="rounded-[24px] p-4 text-white md:px-7 md:py-[26px]"
      style={{ background: "linear-gradient(180deg, #16233A, #1F2D44)" }}
      data-testid="forwards-chart-section"
    >
      <div className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h2 id="forwards-chart-title" className="text-[18px] font-semibold">
            Commission by the month it is paid
          </h2>
          <p className="mt-1 text-[#CBD5E1]">Click a month to see what is in it. Gold: balance paid. Light: balance not yet paid.</p>
        </div>
        <button
          type="button"
          aria-pressed={showTarget}
          onClick={onToggleTarget}
          className={cn(
            "h-10 cursor-pointer rounded-full border px-4 text-[13px] font-semibold",
            showTarget ? "border-[#FBBF24] bg-[rgba(251,191,36,.15)] text-[#FDE68A]" : "border-white/30 bg-transparent text-white",
            FOCUS,
          )}
          data-testid="button-toggle-target"
        >
          Show targets
        </button>
      </div>
      <OverviewGate data={data} isError={isError} error={error} skeleton={<ChartSkeleton />} testId="forwards-chart-body" dark>
        {(o) => <ChartBody months={o.months} selectedIndex={selectedIndex} onSelect={onSelect} showTarget={showTarget} onOpenMonth={onOpenMonth} />}
      </OverviewGate>
    </section>
  );
}
