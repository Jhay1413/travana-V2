import { cn } from "@/lib/utils";
import { statTiles, topBoxes, type StatTile, type TopBox } from "../lib/agent-brief-format";
import type { AgentBriefKpis, AgentBriefStats, BriefDay } from "../types";

const SUB_TONE: Record<TopBox["subTone"], string> = { good: "text-[#6EE7B7]", muted: "text-[#CBD5E1]", amber: "text-[#FDE68A]" };
const TILE_TONE: Record<StatTile["subTone"], string> = { good: "text-[#047857]", bad: "text-[#B91C1C]", muted: "text-[#4B5563]" };

/** Profit, last 7 days, month, target and average per booking. */
export function TopBoxes({ kpis, day, firstName }: { kpis: AgentBriefKpis; day: BriefDay; firstName: string }) {
  return (
    <section aria-label="Profit and target" className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-5" data-testid="agent-brief-top">
      {topBoxes(kpis, day, firstName).map((k, i) => (
        <div
          key={k.key}
          className={cn("rounded-[18px] border border-[#2D4262] bg-[#1F2D44] p-[18px]", i === 0 && "border-[#F59E0B] shadow-[0_0_0_1px_#F59E0B]")}
          data-testid={`agent-brief-top-${k.key}`}
        >
          <div className="text-[13px] text-[#CBD5E1]">{k.label}</div>
          <div className={cn("mt-1 text-[28px] font-bold", i === 0 ? "text-[#FDE68A]" : "text-white")}>{k.value}</div>
          {k.bar !== null && (
            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/15">
              <span className="block h-full rounded-full bg-gradient-to-r from-[#FCD34D] to-[#F59E0B]" style={{ width: `${k.bar}%` }} />
            </span>
          )}
          <div className={cn("mt-1.5 text-[12px]", SUB_TONE[k.subTone])}>{k.sub}</div>
        </div>
      ))}
    </section>
  );
}

/** The six small activity tiles. Figures Travana does not store yet say "Not tracked yet". */
export function StatTiles({ stats, day, onlineSince }: { stats: AgentBriefStats; day: BriefDay; onlineSince: string | null }) {
  return (
    <section aria-label="Activity" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="agent-brief-stats">
      {statTiles(stats, day, onlineSince).map((s) => (
        <div key={s.key} className="rounded-[16px] border border-[#E3E8EF] bg-white px-4 py-3.5" data-testid={`agent-brief-stat-${s.key}`}>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: s.dot }} />
            <span className="text-[12px] text-[#4B5563]">{s.label}</span>
          </div>
          <div className="mt-0.5 text-[26px] font-bold text-[#1F2937]">{s.value}</div>
          <div className={cn("text-[12px] font-semibold", TILE_TONE[s.subTone])}>{s.sub}</div>
        </div>
      ))}
    </section>
  );
}
