import { cn } from "@/lib/utils";
import { avatarColour, headerLine, initials, londonTime } from "../lib/agent-brief-format";
import type { AgentBriefPerson, AgentBriefSwitchItem, BriefDay } from "../types";

interface AgentHeroProps {
  agent: AgentBriefPerson;
  switcher: AgentBriefSwitchItem[];
  day: BriefDay;
  date: string;
  now: Date;
  onDayChange: (day: BriefDay) => void;
  onAgentChange: (userId: string) => void;
}

const HERO_BACKGROUND =
  "radial-gradient(800px 320px at 90% -20%, rgba(251,191,36,.3), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)";

export function AgentHero({ agent, switcher, day, date, now, onDayChange, onAgentChange }: AgentHeroProps) {
  return (
    <section className="flex flex-col gap-[18px] rounded-[24px] px-5 py-6 text-white xl:px-7" style={{ background: HERO_BACKGROUND }} aria-labelledby="agent-brief-name" data-testid="agent-brief-hero">
      <div className="flex flex-wrap items-center justify-between gap-[18px]">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="grid h-16 w-16 flex-none place-items-center rounded-full border-[3px] border-white/25 text-[22px] font-bold text-white"
            style={{ background: avatarColour(agent.id) }}
          >
            {initials(agent.name)}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#FBBF24]">Agent brief</span>
              {day === "today" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10B981]/[0.18] px-2.5 py-[3px] text-[12px] font-semibold text-[#6EE7B7]" data-testid="agent-brief-live-chip">
                  <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-[#10B981]" />
                  Live · {londonTime(now)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.12] px-2.5 py-[3px] text-[12px] font-semibold text-[#CBD5E1]" data-testid="agent-brief-final-chip">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#94A3B8]" />
                  Yesterday, final
                </span>
              )}
            </div>
            <h1 id="agent-brief-name" className="mb-0 mt-1 text-[28px] font-semibold" data-testid="agent-brief-name">
              {agent.name}
            </h1>
            <div className="text-[13px] text-[#CBD5E1]" data-testid="agent-brief-line">
              {headerLine(agent, day, date)}
            </div>
          </div>
        </div>
        <div className="flex gap-1.5 rounded-[14px] bg-white/[0.08] p-[5px]" role="group" aria-label="Day">
          {(["today", "yesterday"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={day === d}
              onClick={() => onDayChange(d)}
              className={cn(
                "min-h-[44px] cursor-pointer rounded-[10px] border-0 px-[18px] text-[14px] font-semibold",
                day === d ? "bg-[#F59E0B] text-[#1F2D44]" : "bg-transparent text-white",
              )}
              data-testid={`agent-brief-day-${d}`}
            >
              {d === "today" ? "Today" : "Yesterday"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Agent">
        {switcher.map((p) => {
          const on = p.id === agent.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onAgentChange(p.id)}
              className={cn(
                "inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border py-0 pl-1.5 pr-3 text-[13px] font-semibold text-white",
                on ? "border-[#F59E0B] bg-[#F59E0B]/20" : "border-white/20 bg-transparent",
              )}
              data-testid={`agent-brief-chip-${p.id}`}
            >
              <span
                aria-hidden="true"
                className="grid h-[26px] w-[26px] place-items-center rounded-full text-[11px] font-semibold text-white"
                style={{ background: avatarColour(p.id) }}
              >
                {initials(p.name)}
              </span>
              {p.name}
              {p.lateCount > 0 && (
                <span className="rounded-full bg-[#FEE2E2] px-[7px] py-px text-[11px] text-[#B91C1C]" data-testid={`agent-brief-chip-late-${p.id}`}>
                  {p.lateCount} late
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
