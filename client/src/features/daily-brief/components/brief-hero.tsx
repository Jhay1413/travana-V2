import { cn } from "@/lib/utils";
import { heroSub, heroTitle, londonClock } from "../lib/brief-format";
import type { BriefDay, BriefScopeKey, BriefScopeOption } from "../types";

interface BriefHeroProps {
  day: BriefDay;
  date: string;
  scope: BriefScopeKey;
  scopeName: string | null;
  scopes: BriefScopeOption[];
  now: Date;
  onDayChange: (day: BriefDay) => void;
  onScopeChange: (scope: BriefScopeKey) => void;
}

const HERO_BACKGROUND =
  "radial-gradient(circle at 100% 0%, rgba(251,191,36,0.22), transparent 45%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)";

export function BriefHero({ day, date, scope, scopeName, scopes, now, onDayChange, onScopeChange }: BriefHeroProps) {
  return (
    <section
      className="rounded-[24px] px-5 py-[22px] text-white xl:px-[30px] xl:py-[26px]"
      style={{ background: HERO_BACKGROUND }}
      data-testid="brief-hero"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#FBBF24]">Daily Brief</span>
            {day === "today" ? (
              <span
                className="inline-flex items-center gap-2 rounded-full bg-[#10B981]/20 px-3 py-1 text-[12px] font-semibold text-[#6EE7B7]"
                data-testid="brief-live-chip"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#34D399] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#34D399]" />
                </span>
                Live · {londonClock(now)}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold text-[#D1D5DB]" data-testid="brief-final-chip">
                Final figures
              </span>
            )}
          </div>
          <h1 className="mt-2 text-[24px] font-semibold leading-tight xl:text-[30px]" data-testid="brief-title">
            {heroTitle(day, date, scopeName)}
          </h1>
          <p className="mt-1 max-w-[560px] text-[13px] text-[#D1D5DB] xl:text-[14px]" data-testid="brief-subline">
            {heroSub(day)}
          </p>
        </div>

        <div className="flex h-11 rounded-[12px] bg-white/10 p-1" role="group" aria-label="Day">
          {(["today", "yesterday"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={day === d}
              onClick={() => onDayChange(d)}
              className={cn(
                "rounded-[9px] px-4 text-[13px] font-semibold capitalize transition xl:text-[14px]",
                day === d ? "bg-[#FBBF24] text-[#1F2937]" : "text-white/80 hover:text-white",
              )}
              data-testid={`brief-day-${d}`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="View for">
        <span className="mr-1 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/60">View for</span>
        {scopes.map((s) => {
          const selected = s.key === scope;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={selected}
              onClick={() => onScopeChange(s.key)}
              className={cn(
                "rounded-full border px-4 py-1.5 text-[13px] font-medium transition",
                selected
                  ? "border-[#FBBF24] bg-[#FBBF24]/20 text-[#FDE68A]"
                  : "border-white/20 bg-transparent text-white/80 hover:border-white/40 hover:text-white",
              )}
              data-testid={`brief-scope-${s.key}`}
            >
              {s.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
