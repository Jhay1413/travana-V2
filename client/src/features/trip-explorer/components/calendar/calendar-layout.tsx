import { TRIP_LIMITS } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { countText, formatMonth, gbp } from "../../lib/trip-format";
import { KIND_META } from "../../lib/trip-status";
import type { TripExplorerModel } from "../../state/use-trip-explorer";
import { EmptyState, ErrorState, LoadingState } from "../layout-states";
import { FOCUS } from "../styles";

/** Twelve months from this one, by travel date; the current month has an amber border. */
export function CalendarLayout({ model }: { model: TripExplorerModel }) {
  const { calendarQuery, dispatch } = model;
  const data = calendarQuery.data;
  if (!data) {
    if (calendarQuery.isError) return <ErrorState message={requestErrorMessage(calendarQuery.error, "The calendar could not be loaded.")} onRetry={() => void calendarQuery.refetch()} />;
    return <LoadingState label="Loading calendar…" />;
  }

  if (data.months.every((month) => month.count === 0)) return <EmptyState />;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {data.months.map((month, index) => {
        const more = month.count - month.items.length;
        return (
          <section
            key={month.month}
            aria-label={formatMonth(month.month)}
            className={cn(
              "flex min-h-[150px] flex-col gap-1.5 rounded-[14px] border bg-white p-3",
              index === 0 ? "border-[#FCD34D]" : "border-[#E3E8EF]",
            )}
            data-testid={`month-trip-${month.month}`}
          >
            <div className="flex items-baseline justify-between">
              <h2 className="m-0 text-sm font-semibold">{formatMonth(month.month)}</h2>
              <span className="text-xs text-[#4B5563]">{countText(month.count, "trip", "trips")}</span>
            </div>
            <div className="text-xs font-semibold text-[#B45309]">{month.count > 0 ? gbp(month.price) : "Nothing yet"}</div>
            {month.items.slice(0, TRIP_LIMITS.calendarItemsPerMonth).map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => dispatch({ type: "openDetail", row })}
                className={cn("flex w-full cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#F8FAFC] px-2 py-1.5 text-left text-xs text-[#111827]", FOCUS)}
                data-testid={`card-trip-${row.id}`}
              >
                <span aria-hidden="true" className="size-2 flex-none rounded-full" style={{ background: KIND_META[row.kind].dot }} />
                <span className="min-w-0 flex-1 truncate">
                  {row.travelDate ? Number(row.travelDate.slice(8, 10)) : "?"} · {row.clientName}
                </span>
              </button>
            ))}
            {more > 0 && <span className="text-[11px] text-[#4B5563]">+ {more} more</span>}
          </section>
        );
      })}
    </div>
  );
}
