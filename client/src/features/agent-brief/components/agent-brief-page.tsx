import { useState, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { ChevronLeft } from "lucide-react";
import { useClock } from "@/features/daily-brief";
import { addDaysToKey, londonDayKey } from "@/lib/london-day";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { useAgentBrief, useCompleteWorkItem, useSaveAgentNote } from "../api/use-agent-brief";
import { agentBriefPath } from "@/lib/agent-brief-links";
import { parseDay } from "../lib/agent-brief-format";
import type { AgentBrief, AgentBriefWorkItem, BriefDay } from "../types";
import { AgentHero } from "./agent-hero";
import { StatTiles, TopBoxes } from "./agent-figures";
import { DayTables } from "./day-tables";
import { DepartureCard, OneToOneCard, PaymentsCard, TimelineCard } from "./side-cards";
import { WorkCard } from "./work-cards";

const BACK_LINK = "inline-flex min-h-[32px] w-fit items-center gap-1.5 text-[13px] font-semibold text-[#B45309] no-underline hover:text-[#92400E]";

function Message({ children, testId, role }: { children: ReactNode; testId: string; role?: "alert" }) {
  return (
    <div className="space-y-3">
      <Link href="/agency/daily-brief" className={BACK_LINK}>
        <ChevronLeft aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
        Back to Daily Brief
      </Link>
      <div className="rounded-[18px] border border-[#E3E8EF] bg-white p-6 text-[14px] text-[#1F2937]" role={role} data-testid={testId}>
        {children}
      </div>
    </div>
  );
}

interface BodyProps {
  brief: AgentBrief;
  day: BriefDay;
  stale: boolean;
  now: Date;
  onDayChange: (day: BriefDay) => void;
  onAgentChange: (userId: string) => void;
}

/** Everything under the back link. Remounted (key) for each person and day, so ticks and drafts never leak across. */
function AgentBriefBody({ brief, day, stale, now, onDayChange, onAgentChange }: BodyProps) {
  // Items ticked in this visit, per card: kept on the card (struck through) so a tick can be undone.
  const [done, setDone] = useState<Record<"Task" | "Ticket", Record<string, AgentBriefWorkItem>>>({ Task: {}, Ticket: {} });
  const setTicked = (kind: "Task" | "Ticket", item: AgentBriefWorkItem, ticked: boolean) =>
    setDone((d) => ({
      ...d,
      [kind]: ticked ? { ...d[kind], [item.id]: item } : Object.fromEntries(Object.entries(d[kind]).filter(([id]) => id !== item.id)),
    }));
  // A failed request puts the tick back the way it was.
  const complete = useCompleteWorkItem((vars) => setTicked(vars.kind, vars.item, !vars.done));
  const saveNote = useSaveAgentNote(brief.agent.id);
  const todayYmd = londonDayKey(now);
  const yesterdayYmd = addDaysToKey(todayYmd, -1);
  const first = brief.agent.firstName;

  const toggle = (kind: "Task" | "Ticket") => (item: AgentBriefWorkItem, nowDone: boolean) => {
    setTicked(kind, item, nowDone);
    complete.mutate({ kind, item, done: nowDone });
  };

  return (
    <div className={cn("flex flex-col gap-5", stale && "opacity-60")} data-testid="agent-brief-body">
      <AgentHero agent={brief.agent} switcher={brief.switcher} day={day} date={brief.date} now={now} onDayChange={onDayChange} onAgentChange={onAgentChange} />
      <TopBoxes kpis={brief.kpis} day={day} firstName={first} />
      <StatTiles stats={brief.stats} day={day} onlineSince={brief.agent.onlineSince} />
      <div className="flex flex-wrap items-start gap-[22px]">
        <div className="flex min-w-0 flex-[2_1_640px] flex-col gap-4">
          <DayTables brief={brief} day={day} />
          <div className="flex flex-wrap items-start gap-4">
            <WorkCard kind="Task" work={brief.tasks} done={done.Task} todayYmd={todayYmd} yesterdayYmd={yesterdayYmd} onToggle={toggle("Task")} />
            <WorkCard kind="Ticket" work={brief.tickets} done={done.Ticket} todayYmd={todayYmd} yesterdayYmd={yesterdayYmd} onToggle={toggle("Ticket")} />
          </div>
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <OneToOneCard
            firstName={first}
            points={brief.points}
            note={brief.note}
            saving={saveNote.isPending}
            onSave={(body, onSaved) => saveNote.mutate(body, { onSuccess: onSaved })}
          />
          <TimelineCard firstName={first} day={day} events={brief.timeline} />
          <DepartureCard firstName={first} departures={brief.departures} />
          <PaymentsCard firstName={first} payments={brief.payments} todayYmd={todayYmd} />
        </div>
      </div>
    </div>
  );
}

export function AgentBriefPage() {
  const { agentId = "" } = useParams<{ agentId: string }>();
  const search = useSearch();
  const [, navigate] = useLocation();
  const day = parseDay(search);
  const now = useClock();
  const query = useAgentBrief(agentId, day);
  const data = query.data;

  if (!data) {
    if (query.isError) {
      const status = (query.error as { status?: number }).status;
      if (status === 403) return <Message testId="agent-brief-forbidden">The Agent brief is for admins, and needs an agency. Open an agency from All Agencies to see it.</Message>;
      if (status === 404) return <Message testId="agent-brief-not-found">That agent was not found in this agency.</Message>;
      return <Message testId="agent-brief-error" role="alert">{requestErrorMessage(query.error, "The Agent brief could not be loaded.")}</Message>;
    }
    return <div className="py-16 text-center text-[14px] text-[#4B5563]" data-testid="agent-brief-loading">Loading the Agent brief...</div>;
  }

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-5 pb-10" data-testid="agent-brief-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/agency/daily-brief" className={BACK_LINK} data-testid="agent-brief-back">
          <ChevronLeft aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
          Back to Daily Brief
        </Link>
        <Link href={`/agents/${encodeURIComponent(data.agent.id)}`} className={BACK_LINK} data-testid="agent-brief-profile-link">
          View profile
        </Link>
      </div>
      <AgentBriefBody
        key={`${data.agent.id}:${data.day}`}
        brief={data}
        day={day}
        stale={query.isPlaceholderData}
        now={now}
        onDayChange={(d) => navigate(agentBriefPath(agentId, d))}
        onAgentChange={(id) => navigate(agentBriefPath(id, day))}
      />
    </div>
  );
}
