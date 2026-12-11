import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { formatDay, gbp, guestsText, rowTitle } from "../../lib/trip-format";
import type { TripExplorerModel } from "../../state/use-trip-explorer";
import { EmptyState, ErrorState, LoadingState } from "../layout-states";
import { Pager } from "../pager";
import { KindPill, StatusPill } from "../pills";
import { CARD, FOCUS } from "../styles";

/** One card per row, three across, 30 to a page. */
export function CardsLayout({ model }: { model: TripExplorerModel }) {
  const { state, itemsQuery, dispatch } = model;
  const data = itemsQuery.data;
  if (!data) {
    if (itemsQuery.isError) return <ErrorState message={requestErrorMessage(itemsQuery.error, "The trips could not be loaded.")} onRetry={() => void itemsQuery.refetch()} />;
    return <LoadingState label="Loading trips…" />;
  }
  if (data.total === 0) return <EmptyState />;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.items.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => dispatch({ type: "openDetail", row })}
            className={cn(
              "flex cursor-pointer flex-col items-start gap-2 rounded-[14px] bg-white p-3.5 text-left text-[#111827]",
              state.detail?.id === row.id ? "border-2 border-[#F59E0B]" : "border border-[#E3E8EF]",
              FOCUS,
            )}
            data-testid={`card-trip-${row.id}`}
          >
            <span className="flex w-full justify-between gap-2">
              <KindPill kind={row.kind} />
              <StatusPill status={row.status} />
            </span>
            <b className="text-[15px] font-semibold">{row.clientName}</b>
            <span className="text-[13px] text-[#374151]">{rowTitle(row)}</span>
            <span className="flex w-full justify-between gap-2 text-xs text-[#4B5563]">
              <span>
                {formatDay(row.travelDate)} · {guestsText(row)}
              </span>
              <b className="font-semibold text-[#111827]">{gbp(row.price)}</b>
            </span>
          </button>
        ))}
      </div>
      <div className={CARD}>
        <Pager page={state.page} pageSize={model.pageSize} total={data.total} onPage={(page) => dispatch({ type: "setPage", page })} />
      </div>
    </div>
  );
}
