import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { londonDayKey } from "@/lib/london-day";
import { useProfitTrend } from "../api/use-money-first";
import { buildTrendModel, type BarTone } from "../lib/trend-bars";
import { CardNote } from "./shared/bits";
import { SECTION_CARD } from "./shared/controls";

const TONE: Record<BarTone, string> = {
  met: "bg-emerald-500",
  missed: "bg-social-orange",
  current: "bg-amber-300",
  neutral: "bg-social-navy/60",
};

export function ProfitTrendCard({ branchId }: { branchId?: string }) {
  const q = useProfitTrend(branchId);
  const model = q.data ? buildTrendModel(q.data.rows, londonDayKey(new Date()).slice(0, 7)) : null;

  return (
    <section aria-labelledby="profit-trend-title" className={SECTION_CARD} data-testid="card-profit-trend">
      <h2 id="profit-trend-title" className="text-[15px] font-semibold xl:text-[17px]">
        Profit by month against target
      </h2>
      {q.isError && !q.data ? (
        <CardNote tone="error" testId="profit-trend-error">
          Couldn't load monthly profit.
        </CardNote>
      ) : !model ? (
        <div className="mt-4 space-y-2" data-testid="profit-trend-loading">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-[22px] w-full" />
          ))}
        </div>
      ) : (
        <>
          <p className="mb-4 mt-0.5 text-[12px] text-social-muted xl:text-[14px]" data-testid="text-profit-trend-sub">
            {model.subtitle}
          </p>
          {model.bars.map((b) => (
            <div key={b.key} className="grid grid-cols-[44px_minmax(0,1fr)_80px] items-center gap-3 py-1.5" data-testid={`bar-profit-${b.key}`}>
              <span className="text-social-muted">{b.label}</span>
              <span className="relative h-[22px] rounded-md bg-status-draft-bg">
                <span className={cn("absolute inset-y-0 left-0 rounded-md", TONE[b.tone])} style={{ width: `${b.widthPct}%` }} />
                {b.markerPct !== null && (
                  <span aria-hidden className="absolute -bottom-1 -top-1 border-l-2 border-dashed border-foreground" style={{ left: `${b.markerPct}%` }} />
                )}
              </span>
              <b className="text-right font-semibold">{b.value}</b>
            </div>
          ))}
          <p className="mt-2.5 text-[12px] text-social-muted" data-testid="text-profit-trend-footnote">
            {model.footnote}
          </p>
        </>
      )}
    </section>
  );
}
