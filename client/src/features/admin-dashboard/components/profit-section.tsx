import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useHeadline } from "../api/use-money-first";
import { buildProfitTiles, currentMonthName } from "../lib/profit-tiles";
import { buildTargetCard, type TargetCardModel } from "../lib/target-card";
import { useNow } from "../state/use-now";
import { CardNote } from "./shared/bits";

function TargetCard({ model }: { model: TargetCardModel }) {
  const { sentence } = model;
  return (
    <div
      className="flex flex-col gap-[18px] rounded-[20px] bg-admin-hero p-5 text-white min-[721px]:col-span-2 min-[1101px]:col-span-1 min-[1101px]:row-span-2 xl:p-[26px]"
      data-testid="card-target"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-medium text-slate-300 xl:text-[15px]" data-testid="text-target-title">
          {model.title}
        </h2>
        <span className="rounded-full bg-social-orange/20 px-2.5 py-1 text-[12px] font-semibold text-amber-300" data-testid="text-target-chip">
          {model.chip}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-6">
        <svg width="150" height="150" viewBox="0 0 120 120" role="img" aria-label={model.ringAria} data-testid="target-ring">
          <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="12" />
          <circle
            cx="60"
            cy="60"
            r="50"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={model.dash}
            transform="rotate(-90 60 60)"
          />
          <text x="60" y="58" textAnchor="middle" fill="#fff" fontSize="26" fontWeight="600">
            {model.pct}%
          </text>
          <text x="60" y="76" textAnchor="middle" fill="#CBD5E1" fontSize="10">
            {model.ringOf}
          </text>
        </svg>
        <div className="flex flex-col gap-1.5">
          <div className="text-[32px] font-semibold leading-none xl:text-[40px]" data-testid="text-target-made">
            {model.madeThisMonth}
          </div>
          <div className="text-slate-300">made this month</div>
          <div className="mt-2 text-[18px] font-semibold text-amber-300 xl:text-[22px]" data-testid="text-target-remaining">
            {model.stillToMake}
          </div>
          <div className="text-slate-300">still to make</div>
        </div>
      </div>
      <p className="rounded-xl bg-white/10 px-4 py-3.5 leading-[1.55]" data-testid="text-target-sentence">
        {sentence.lead}
        {sentence.bold && <b className="font-semibold text-amber-300">{sentence.bold}</b>}
        {sentence.tail}
        {model.kind === "none" && (
          <Link href="/agency/targets" className="font-semibold text-amber-300 hover:underline" data-testid="link-target-set">
            Set a target
          </Link>
        )}
      </p>
    </div>
  );
}

/** Dark target card plus the four profit tiles. */
export function ProfitSection({
  branchId,
  monthTarget,
  monthName,
  targetStale = false,
}: {
  branchId?: string;
  monthTarget: number;
  monthName: string;
  /** The target comes from the stats query, which is still showing the previous branch's figures. */
  targetStale?: boolean;
}) {
  const now = useNow();
  const q = useHeadline(branchId);
  // During a branch switch either query may still hold the old branch's figures: show the skeleton, never a mix.
  const data = q.isPlaceholderData || targetStale ? undefined : q.data;

  return (
    <section
      aria-label="Profit and target"
      className="grid grid-cols-1 gap-4 min-[721px]:grid-cols-2 min-[1101px]:grid-cols-[minmax(300px,1.2fr)_repeat(2,minmax(0,1fr))]"
      data-testid="section-profit-target"
    >
      {q.isError && !data ? (
        <CardNote tone="error" testId="profit-target-error">
          Couldn't load the profit figures.
        </CardNote>
      ) : !data ? (
        <>
          <Skeleton className="h-[300px] rounded-[20px] min-[721px]:col-span-2 min-[1101px]:col-span-1 min-[1101px]:row-span-2" data-testid="profit-target-loading" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[130px] rounded-[20px]" />
          ))}
        </>
      ) : (
        <>
          <TargetCard
            model={buildTargetCard({
              target: monthTarget,
              monthProfit: data.month.profit,
              workingDaysLeft: data.workingDaysLeft,
              avgPerBooking: data.avgPerBooking.value,
              monthName: monthName || currentMonthName(now),
            })}
          />
          {buildProfitTiles(data, now).map((t) => (
            <div
              key={t.key}
              className="flex flex-col gap-1 rounded-[20px] border border-social-border bg-card px-[18px] py-5 xl:px-[22px]"
              data-testid={`tile-profit-${t.key}`}
            >
              <span className="text-social-muted">{t.label}</span>
              <span className="text-[26px] font-semibold leading-[1.2] tabular-nums xl:text-[32px]" data-testid={`tile-profit-${t.key}-value`}>
                {t.value}
              </span>
              <span className="text-[12px] text-social-muted xl:text-[13px]">{t.sub}</span>
              {t.trend && (
                <span
                  className={cn("mt-1.5 text-[12px] font-semibold", t.trend.direction === "up" ? "text-status-scheduled-fg" : "text-status-failed-fg")}
                  data-testid={`tile-profit-${t.key}-trend`}
                >
                  {t.trend.text}
                </span>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
