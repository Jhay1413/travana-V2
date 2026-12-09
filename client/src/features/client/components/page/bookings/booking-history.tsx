import type { BookingHistoryEntry } from "@shared/booking-checklist";
import { historyWhen } from "@/features/client/lib/booking-checklist-view";

/** The newest few things that happened on the booking (from now on only: older changes were not recorded). */
export function BookingHistory({ bookingId, entries, now }: { bookingId: string; entries: BookingHistoryEntry[]; now: Date }) {
  if (entries.length === 0) return null;
  return (
    <div data-testid={`booking-history-${bookingId}`}>
      <div className="mb-1 text-[13px] font-semibold">Recent updates</div>
      {entries.map((e) => (
        <div key={e.id} className="border-t border-[#F1F4F8] py-2 text-[12px] dark:border-border" data-testid={`booking-history-item-${e.id}`}>
          <b className="font-semibold">{e.what}</b> <span className="text-[#4B5563] dark:text-muted-foreground">· {historyWhen(e.at, now)}</span>
          {e.effect && <div className="break-words text-[#374151] dark:text-foreground">{e.effect}</div>}
        </div>
      ))}
    </div>
  );
}
