import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ForwardsOverview } from "../types";
import { buildHero } from "../lib/hero";
import { londonLongDate } from "../lib/dates";
import { GOLD_TEXT_STYLE } from "./styles";
import { OverviewGate } from "./overview-gate";

const HERO_BG =
  "radial-gradient(900px 380px at 85% -10%, rgba(251,191,36,.35), transparent 60%), radial-gradient(600px 300px at 0% 120%, rgba(59,130,246,.25), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)";

interface HeroProps {
  data: ForwardsOverview | undefined;
  isError: boolean;
  error: unknown;
  now: Date;
  onExport: () => void;
  exporting: boolean;
}

function HeroSkeleton() {
  return (
    <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className={cn("h-[120px] rounded-[18px] bg-white/10", i === 0 && "sm:col-span-2 min-[1101px]:col-span-1")} />
      ))}
    </div>
  );
}

export function ForwardsHero({ data, isError, error, now, onExport, exporting }: HeroProps) {
  return (
    <section
      aria-labelledby="forwards-title"
      className="relative overflow-hidden rounded-[24px] px-5 py-6 text-white md:px-9 md:py-[34px]"
      style={{ background: HERO_BG }}
      data-testid="forwards-hero"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold tracking-[.16em] text-[#FBBF24]" data-testid="text-forwards-kicker">
            FORWARDS
          </div>
          <h1 id="forwards-title" className="mt-1.5 text-[24px] font-semibold md:text-[30px]" data-testid="text-forwards-title">
            Commission on its way to you
          </h1>
          <p className="mt-1.5 max-w-[560px] leading-[1.6] text-[#CBD5E1]" data-testid="text-forwards-intro">
            Tour operators pay commission 8 weeks before each holiday departs. This is what your booked holidays will pay you, month by month. As at{" "}
            {londonLongDate(now)}.
          </p>
        </div>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onExport}
            disabled={exporting}
            className="h-11 cursor-pointer rounded-xl border border-white/30 bg-white/[.08] px-[18px] font-semibold text-white focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24] disabled:opacity-60"
            data-testid="button-forwards-export"
          >
            Export
          </button>
        </div>
      </div>

      <OverviewGate data={data} isError={isError} error={error} skeleton={<HeroSkeleton />} testId="forwards-hero-body" dark>
        {(o) => {
          const hero = buildHero(o);
          return (
            <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]" data-testid="forwards-hero-boxes">
              <div
                className="rounded-[18px] border border-[rgba(251,191,36,.35)] bg-white/[.07] px-5 py-[22px] sm:col-span-2 md:px-6 min-[1101px]:col-span-1"
                data-testid="hero-next-month"
              >
                <div className="text-[#CBD5E1]">{hero.next.label}</div>
                <div className="text-[40px] font-bold leading-[1.1] md:text-[54px]" style={GOLD_TEXT_STYLE} data-testid="hero-next-month-value">
                  {hero.next.value}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  {hero.next.pill && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[12px] font-semibold",
                        hero.next.pill.tone === "up" ? "bg-[rgba(16,185,129,.2)] text-[#6EE7B7]" : "bg-[rgba(239,68,68,.2)] text-[#FCA5A5]",
                      )}
                      data-testid="hero-next-month-pill"
                    >
                      {hero.next.pill.text}
                    </span>
                  )}
                  <span className="text-[13px] text-[#CBD5E1]" data-testid="hero-next-month-sub">
                    {hero.next.sub}
                  </span>
                </div>
              </div>
              {hero.stats.map((h) => (
                <div key={h.key} className="rounded-[18px] border border-white/[.12] bg-white/[.07] px-5 py-[22px]" data-testid={`hero-stat-${h.key}`}>
                  <div className="text-[#CBD5E1]">{h.label}</div>
                  <div className="mt-1 text-[26px] font-semibold leading-[1.2] md:text-[30px]" data-testid={`hero-stat-${h.key}-value`}>
                    {h.value}
                  </div>
                  <div className="mt-0.5 text-[13px] text-[#CBD5E1]" data-testid={`hero-stat-${h.key}-sub`}>
                    {h.sub}
                  </div>
                </div>
              ))}
            </div>
          );
        }}
      </OverviewGate>
    </section>
  );
}
