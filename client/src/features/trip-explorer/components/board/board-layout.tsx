import { TRIP_LIMITS, type TripBoardColumn, type TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { formatDay, gbpShort, rowTitle } from "../../lib/trip-format";
import { KIND_META, statusColours } from "../../lib/trip-status";
import type { TripExplorerModel } from "../../state/use-trip-explorer";
import { EmptyState, ErrorState, LoadingState } from "../layout-states";
import { FOCUS } from "../styles";

function dotColour(column: TripBoardColumn): string {
  // "all" shows one column per kind; a single kind shows one column per stored status.
  if (column.kind && column.key.includes(":")) return statusColours(column.key)[1];
  return column.kind ? KIND_META[column.kind].dot : "#94A3B8";
}

function BoardCard({ row, onOpen }: { row: TripRow; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn("flex cursor-pointer flex-col gap-1 rounded-xl border border-[#E3E8EF] bg-white px-3 py-2.5 text-left text-[#111827]", FOCUS)}
      data-testid={`card-trip-${row.id}`}
    >
      <b className="text-[13px] font-semibold">{row.clientName}</b>
      <span className="text-xs text-[#374151]">{rowTitle(row)}</span>
      <span className="flex w-full justify-between text-xs text-[#4B5563]">
        <span>{formatDay(row.travelDate)}</span>
        <b className="font-semibold text-[#111827]">{row.price === null ? "—" : gbpShort(row.price)}</b>
      </span>
    </button>
  );
}

/** One column per kind (all) or per stored status (a single kind), six cards each with a "+ n more" line. */
export function BoardLayout({ model }: { model: TripExplorerModel }) {
  const { boardQuery, dispatch } = model;
  const data = boardQuery.data;
  if (!data) {
    if (boardQuery.isError) return <ErrorState message={requestErrorMessage(boardQuery.error, "The board could not be loaded.")} onRetry={() => void boardQuery.refetch()} />;
    return <LoadingState label="Loading board…" />;
  }

  if (data.columns.every((column) => column.count === 0)) return <EmptyState />;

  return (
    <div className="flex gap-3 overflow-x-auto pb-1.5">
      {data.columns.map((column) => {
        const more = column.count - column.items.length;
        return (
          <section
            key={column.key}
            aria-label={column.label}
            className="flex shrink-0 basis-[230px] flex-col gap-2 rounded-2xl bg-[#EEF1F5] p-2.5"
            data-testid={`column-trip-${column.key}`}
          >
            <div className="flex items-center justify-between px-1 py-0.5">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-full" style={{ background: dotColour(column) }} />
                <h2 className="m-0 text-[13px] font-semibold">{column.label}</h2>
              </span>
              <span className="text-xs text-[#4B5563]">
                {column.count} · {gbpShort(column.price)}
              </span>
            </div>
            {column.items.slice(0, TRIP_LIMITS.boardItemsPerColumn).map((row) => (
              <BoardCard key={row.id} row={row} onOpen={() => dispatch({ type: "openDetail", row })} />
            ))}
            {more > 0 && <span className="p-1 text-center text-xs text-[#4B5563]">+ {more} more</span>}
          </section>
        );
      })}
    </div>
  );
}
