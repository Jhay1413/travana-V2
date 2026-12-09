import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Kpi, KpiTone } from "../lib/grid-model";
import { londonLongDate } from "../lib/history";
import { SegButton, GROUP } from "./seg-button";

const HERO_BG =
  "radial-gradient(800px 320px at 90% -20%, rgba(251,191,36,.3), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)";

const TONE_COLOR: Record<KpiTone, string> = { gold: "text-[#FDE68A]", white: "text-white", good: "text-[#6EE7B7]", bad: "text-[#FCA5A5]" };

interface HeroProps {
  years: number[];
  year: number;
  onYear: (year: number) => void;
  kpis: Kpi[] | null;
  errorMessage: string | null;
  now: Date;
}

export function TargetsHero({ years, year, onYear, kpis, errorMessage, now }: HeroProps) {
  return (
    <section
      aria-labelledby="tg"
      className="rounded-[24px] px-5 py-6 text-white md:px-8 md:py-7"
      style={{ background: HERO_BG }}
      data-testid="targets-hero"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold tracking-[.16em] text-[#FBBF24]">TARGETS</div>
          <h1 id="tg" className="mt-1.5 text-[24px] font-semibold md:text-[30px]" data-testid="targets-title">
            Targets for agents, shops and homeworkers
          </h1>
          <p className="mt-1.5 max-w-[620px] leading-[1.6] text-[#CBD5E1]" data-testid="targets-intro">
            Set monthly targets for each person and shop, then track them month by month. As at {londonLongDate(now)}.
          </p>
        </div>
        <div role="group" aria-label="Year" className={cn(GROUP, "bg-white/[.08] rounded-[14px] gap-1.5")}>
          {years.map((y) => (
            <SegButton key={y} on={y === year} dark onClick={() => onYear(y)} testId={`targets-year-${y}`}>
              {String(y)}
            </SegButton>
          ))}
        </div>
      </div>

      {kpis ? (
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]" data-testid="targets-kpis">
          {kpis.map((k, i) => (
            <div
              key={k.key}
              className={cn("rounded-2xl border bg-white/[.07] px-[18px] py-[18px]", i === 0 ? "border-[rgba(251,191,36,.4)]" : "border-white/[.12]")}
              data-testid={`targets-kpi-${k.key}`}
            >
              <div className="text-[13px] text-[#CBD5E1]" data-testid={`targets-kpi-${k.key}-label`}>
                {k.label}
              </div>
              <div className={cn("mt-1 whitespace-nowrap text-[24px] font-bold", TONE_COLOR[k.tone])} data-testid={`targets-kpi-${k.key}-value`}>
                {k.value}
              </div>
              <div className="mt-0.5 text-[12px] text-[#CBD5E1]" data-testid={`targets-kpi-${k.key}-sub`}>
                {k.sub}
              </div>
            </div>
          ))}
        </div>
      ) : errorMessage ? (
        <div className="py-6 text-center text-[13px] text-red-200" data-testid="targets-hero-error">
          {errorMessage}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]" data-testid="targets-hero-loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[104px] rounded-2xl bg-white/10" />
          ))}
        </div>
      )}
    </section>
  );
}

