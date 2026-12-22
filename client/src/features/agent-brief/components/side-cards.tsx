import { useState } from "react";
import { gbp } from "@/lib/money";
import { cn } from "@/lib/utils";
import { AGENT_BRIEF_NOTE_MAX } from "@shared/agent-brief/agent-brief.contract";
import {
  dayTitle,
  departureStatus,
  londonTime,
  paymentWhen,
  POINT_TAG,
  savedMessage,
  shortDayName,
  TIMELINE_DOT,
} from "../lib/agent-brief-format";
import type { AgentBriefDeparture, AgentBriefEvent, AgentBriefNote, AgentBriefPayment, AgentBriefPoint, BriefDay } from "../types";

const CARD = "rounded-[20px] border border-[#E3E8EF] bg-white px-5 py-[18px]";

interface OneToOneProps {
  firstName: string;
  points: AgentBriefPoint[];
  note: AgentBriefNote;
  saving: boolean;
  onSave: (body: string, done: () => void) => void;
}

/** "For the 1-to-1": talking points from the figures, and the manager's running note (managers only). */
export function OneToOneCard({ firstName, points, note, saving, onSave }: OneToOneProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const value = draft ?? note.body;
  return (
    <section aria-labelledby="agent-brief-1to1" className="rounded-[20px] border border-[#FDE68A] bg-white px-5 py-[18px]" data-testid="agent-brief-1to1">
      <h2 id="agent-brief-1to1" className="m-0 text-[16px] font-semibold text-[#1F2937]">For the 1-to-1</h2>
      <p className="mb-1.5 mt-0.5 text-[12px] text-[#4B5563]">Picked from {firstName}’s figures</p>
      {points.map((p) => {
        const tag = POINT_TAG[p.kind];
        return (
          <div key={p.key} className="flex items-start gap-2.5 border-t border-[#F1F4F8] py-[9px]" data-testid={`agent-brief-point-${p.key}`}>
            <span className="flex-none whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold" style={{ background: tag.bg, color: tag.fg }}>{p.kind}</span>
            <span className="text-[13px] leading-[1.5]">{p.text}</span>
          </div>
        );
      })}
      <label className="mt-2.5 flex flex-col gap-1.5 text-[13px] font-semibold text-[#1F2937]">
        Your notes on {firstName}
        <textarea
          rows={4}
          value={value}
          maxLength={AGENT_BRIEF_NOTE_MAX}
          onChange={(e) => {
            setDraft(e.target.value);
            setMessage("");
          }}
          placeholder="What you agreed, what to check tomorrow…"
          className="resize-y rounded-[12px] border border-[#CBD5E1] px-3 py-2.5 text-[13px] font-normal leading-[1.5]"
          data-testid="agent-brief-note"
        />
      </label>
      <div className="mt-2 flex items-center gap-2.5">
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(value, () => { setDraft(null); setMessage("saved"); })}
          className="h-11 cursor-pointer rounded-[12px] border-0 bg-[#F59E0B] px-4 font-bold text-[#1F2D44] disabled:opacity-60"
          data-testid="agent-brief-note-save"
        >
          Save notes
        </button>
        <span role="status" className="text-[12px] font-semibold text-[#047857]" data-testid="agent-brief-note-status">
          {message === "saved" ? savedMessage(note.updatedAt) : ""}
        </span>
      </div>
    </section>
  );
}

export function TimelineCard({ firstName, day, events }: { firstName: string; day: BriefDay; events: AgentBriefEvent[] }) {
  return (
    <section aria-labelledby="agent-brief-timeline" className={CARD} data-testid="agent-brief-timeline">
      <h2 id="agent-brief-timeline" className="m-0 text-[16px] font-semibold text-[#1F2937]">{dayTitle(firstName, day)}</h2>
      {events.length === 0 && <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid="agent-brief-timeline-empty">No activity logged.</p>}
      <ol className="mb-0 ml-0 mt-2.5 list-none border-l-2 border-[#E3E8EF] p-0 pl-1">
        {events.map((e, i) => (
          <li key={`${e.at}-${i}`} className="relative pb-3.5 pl-4">
            <span aria-hidden="true" className="absolute -left-[7px] top-[3px] h-3 w-3 rounded-full border-2 border-white" style={{ background: TIMELINE_DOT[e.kind] }} />
            <div className="text-[12px] tabular-nums text-[#4B5563]">{londonTime(e.at)}</div>
            <div className="text-[13px]">{e.text}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function DepartureCard({ firstName, departures }: { firstName: string; departures: AgentBriefDeparture[] }) {
  return (
    <section aria-labelledby="agent-brief-departures" className={CARD} data-testid="agent-brief-departures">
      <h2 id="agent-brief-departures" className="m-0 text-[16px] font-semibold text-[#1F2937]">{firstName}’s departures, next 7 days</h2>
      {departures.map((d) => {
        const s = departureStatus(d);
        return (
          <div key={d.bookingId} className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-[12px] bg-[#F8FAFC] px-3 py-2.5" data-testid={`agent-brief-departure-${d.bookingId}`}>
            <span className="w-20 text-[12px] font-semibold text-[#B45309]">{shortDayName(d.date)}</span>
            <div className="min-w-0 flex-[1_1_200px]">
              <b className="font-semibold">{d.clientName}</b>
              {d.trip && <span className="text-[13px] text-[#4B5563]"> · {d.trip}</span>}
            </div>
            <span className={cn("rounded-full px-2.5 py-1 text-[12px] font-semibold", s.ready ? "bg-[#D1FAE5] text-[#047857]" : "bg-[#FEE2E2] text-[#B91C1C]")}>{s.text}</span>
          </div>
        );
      })}
      {departures.length === 0 && <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid="agent-brief-departures-empty">No departures this week.</p>}
    </section>
  );
}

export function PaymentsCard({ firstName, payments, todayYmd }: { firstName: string; payments: AgentBriefPayment[]; todayYmd: string }) {
  return (
    <section aria-labelledby="agent-brief-payments" className={CARD} data-testid="agent-brief-payments">
      <h2 id="agent-brief-payments" className="m-0 text-[16px] font-semibold text-[#1F2937]">Payments {firstName} needs to chase</h2>
      {payments.map((p) => {
        const when = paymentWhen(p, todayYmd);
        return (
          <div key={p.bookingId} className="mt-2 flex flex-wrap items-center gap-2.5 border-t border-[#F1F4F8] py-3" data-testid={`agent-brief-payment-${p.bookingId}`}>
            <div className="flex-[1_1_200px]">
              <b className="font-semibold">{p.clientName}</b>
              <div className="text-[12px] text-[#4B5563]">{[p.trip, p.haysRef].filter(Boolean).join(" · ")}</div>
            </div>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", when.overdue ? "bg-[#FEE2E2] text-[#B91C1C]" : "bg-[#FEF3C7] text-[#92400E]")}>{when.text}</span>
            <b className="font-bold">{gbp(p.amount)}</b>
          </div>
        );
      })}
      {payments.length === 0 && <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid="agent-brief-payments-empty">Nothing to chase this week.</p>}
    </section>
  );
}
