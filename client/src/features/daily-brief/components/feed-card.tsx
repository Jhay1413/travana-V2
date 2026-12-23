import { feedClock } from "../lib/brief-format";
import type { BriefDay, BriefFeedItem, BriefFeedKind } from "../types";

const DOT_COLOURS: Record<BriefFeedKind, string> = {
  enquiry: "#3B82F6",
  quote: "#F59E0B",
  booking: "#10B981",
  lost: "#9CA3AF",
  payment: "#10B981",
};

export function FeedCard({ day, items }: { day: BriefDay; items: BriefFeedItem[] }) {
  return (
    <section className="rounded-[20px] border border-[#E3E8EF] bg-white p-4 xl:p-5" data-testid="brief-feed">
      <h2 className="mb-3 text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">{day === "today" ? "Happening now" : "Yesterday's activity"}</h2>
      {items.length === 0 ? (
        <p className="py-3 text-[13px] text-[#4B5563]" data-testid="brief-feed-empty">
          {day === "today" ? "Nothing has happened yet today." : "Nothing was logged yesterday."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {items.map((i) => (
            <li key={i.id} className="flex items-start gap-3" data-testid={`brief-feed-item-${i.kind}`}>
              <span className="w-11 shrink-0 pt-px text-[12px] font-medium tabular-nums text-[#4B5563]">{feedClock(i.at)}</span>
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: DOT_COLOURS[i.kind] }} aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[13px] text-[#1F2937] [overflow-wrap:anywhere]">{i.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
