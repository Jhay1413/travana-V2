import { cn } from "@/lib/utils";
import { meetingProgress } from "../lib/brief-format";
import type { BriefMeeting, BriefMeetingKind } from "../types";

const KIND_STYLES: Record<BriefMeetingKind, string> = {
  Win: "bg-[#D1FAE5] text-[#047857]",
  Money: "bg-[#FEE2E2] text-[#B91C1C]",
  Travel: "bg-[#DBEAFE] text-[#1D4ED8]",
  Team: "bg-[#EDE9FE] text-[#6D28D9]",
  "Check in": "bg-[#F3F4F6] text-[#4B5563]",
  Target: "bg-[#FEF3C7] text-[#92400E]",
};

interface MeetingCardProps {
  meeting: BriefMeeting;
  onTick: (pointKey: string, ticked: boolean) => void;
}

export function MeetingCard({ meeting, onTick }: MeetingCardProps) {
  return (
    <section className="rounded-[20px] border-2 border-[#F59E0B] bg-white p-4 xl:p-5" data-testid="brief-meeting">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">Morning meeting</h2>
        <span className="text-[12px] font-medium text-[#4B5563]" data-testid="brief-meeting-progress">
          {meetingProgress(meeting.points)}
        </span>
      </div>
      {meeting.points.length === 0 ? (
        <p className="py-4 text-[13px] text-[#4B5563]" data-testid="brief-meeting-empty">Nothing to talk through yet.</p>
      ) : (
        <ul className="space-y-2.5">
          {meeting.points.map((p) => (
            <li key={p.key} className="flex items-start gap-3" data-testid={`brief-point-${p.key}`}>
              <input
                type="checkbox"
                checked={p.ticked}
                onChange={(e) => onTick(p.key, e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#F59E0B]"
                aria-label={p.text}
                data-testid={`brief-tick-${p.key}`}
              />
              <div className="min-w-0 flex-1">
                <span className={cn("mr-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", KIND_STYLES[p.kind])}>{p.kind}</span>
                <span className={cn("text-[13px] text-[#1F2937] [overflow-wrap:anywhere]", p.ticked && "text-[#4B5563] line-through")}>{p.text}</span>
                {p.ticked && p.tickedByName && <span className="ml-2 text-[11px] text-[#4B5563]">Covered by {p.tickedByName}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
