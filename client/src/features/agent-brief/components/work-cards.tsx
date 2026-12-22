import { cn } from "@/lib/utils";
import { lateLabel, workSub, workSummary } from "../lib/agent-brief-format";
import type { AgentBriefWork, AgentBriefWorkItem } from "../types";

export type WorkKind = "Task" | "Ticket";

interface WorkCardProps {
  kind: WorkKind;
  work: AgentBriefWork;
  /** Items ticked in this visit, kept on the card (struck through) so a tick can be undone. */
  done: Record<string, AgentBriefWorkItem>;
  todayYmd: string;
  yesterdayYmd: string;
  onToggle: (item: AgentBriefWorkItem, done: boolean) => void;
}

/** The items still to show: what the server listed (minus anything ticked here) plus what was ticked here. */
export function mergeWork(work: AgentBriefWork, done: Record<string, AgentBriefWorkItem>): AgentBriefWorkItem[] {
  const ids = new Set(work.items.map((i) => i.id));
  const extra = Object.values(done).filter((i) => !ids.has(i.id));
  return [...work.items, ...extra].sort((a, b) => b.daysLate - a.daysLate);
}

export function WorkCard({ kind, work, done, todayYmd, yesterdayYmd, onToggle }: WorkCardProps) {
  const title = kind === "Task" ? "Tasks" : "Tickets";
  const items = mergeWork(work, done);
  const open = items.filter((i) => !done[i.id]);
  const overdue = open.filter((i) => i.daysLate > 0).length;
  return (
    <section aria-label={title} className="min-w-0 flex-[1_1_300px] rounded-[20px] border border-[#E3E8EF] bg-white px-5 py-[18px]" data-testid={`agent-brief-${kind.toLowerCase()}s`}>
      <div className="flex items-baseline justify-between gap-2.5">
        <h2 className="m-0 text-[16px] font-semibold text-[#1F2937]">{title}</h2>
        <span
          className={cn("rounded-full px-2.5 py-[3px] text-[12px] font-semibold", overdue > 0 ? "bg-[#FEE2E2] text-[#B91C1C]" : "bg-[#F1F4F8] text-[#374151]")}
          data-testid={`agent-brief-${kind.toLowerCase()}s-summary`}
        >
          {workSummary(open.length, overdue)}
        </span>
      </div>
      {items.map((i) => {
        const isDone = Boolean(done[i.id]);
        return (
          <label key={i.id} className="mt-2 flex cursor-pointer items-start gap-2.5 border-t border-[#F1F4F8] py-2.5" data-testid={`agent-brief-${kind.toLowerCase()}-${i.id}`}>
            <input
              type="checkbox"
              checked={isDone}
              onChange={() => onToggle(i, !isDone)}
              className="m-0 mt-0.5 h-5 w-5 flex-none accent-[#F59E0B]"
              aria-label={`${isDone ? "Reopen" : "Mark done"}: ${i.title}`}
            />
            <span className={cn("flex-1 text-[13px]", isDone && "text-[#9CA3AF] line-through")}>
              {i.title}
              <span className="block text-[12px] text-[#4B5563]">{workSub(kind, i, todayYmd, yesterdayYmd)}</span>
            </span>
            {isDone ? (
              <span className="whitespace-nowrap rounded-full bg-[#D1FAE5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">Done</span>
            ) : i.daysLate > 0 ? (
              <span className="whitespace-nowrap rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">{lateLabel(i.daysLate)}</span>
            ) : null}
          </label>
        );
      })}
      {items.length === 0 && <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid={`agent-brief-${kind.toLowerCase()}s-empty`}>Nothing open.</p>}
    </section>
  );
}
