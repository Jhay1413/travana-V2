import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { gridTemplate, tableMinWidth } from "../../lib/trip-columns";
import { gbp, ukDay } from "../../lib/trip-format";
import { buildTableRows } from "../../lib/trip-groups";
import { footMargin } from "../../lib/trip-summary";
import type { TripExplorerModel } from "../../state/use-trip-explorer";
import { ErrorState, LoadingState } from "../layout-states";
import { Pager } from "../pager";
import { CARD } from "../styles";
import { GroupRow } from "./group-row";
import { TableHead } from "./table-head";
import { TableRow } from "./table-row";

/** The sortable, groupable table with its totals line and pager. */
export function TripTable({ model }: { model: TripExplorerModel }) {
  const { state, itemsQuery, summaryQuery, columns, prefs, dispatch, agentNames } = model;
  const data = itemsQuery.data;
  const totals = summaryQuery.data?.totals;
  const template = useMemo(() => gridTemplate(columns), [columns]);
  const today = useMemo(() => ukDay(new Date()), []);
  const rows = useMemo(
    () => (data ? buildTableRows(data.items, summaryQuery.data?.groups ?? [], state.groupBy, { kind: state.filters.kind, agentNames }) : []),
    [data, summaryQuery.data, state.groupBy, state.filters.kind, agentNames],
  );

  if (!data) {
    if (itemsQuery.isError) return <ErrorState message={requestErrorMessage(itemsQuery.error, "The trips could not be loaded.")} onRetry={() => void itemsQuery.refetch()} />;
    return <LoadingState label="Loading trips…" />;
  }

  const allChecked = data.items.length > 0 && data.items.every((row) => state.selected[row.id] !== undefined);

  return (
    <div className={cn(CARD, "overflow-hidden")} data-testid="table-trip">
      <div className="overflow-x-auto">
        <div role="table" aria-label="Results" style={{ minWidth: tableMinWidth(columns) }}>
          <TableHead
            columns={columns}
            template={template}
            sort={state.sort}
            dir={state.dir}
            allChecked={allChecked}
            onSort={(column) => dispatch({ type: "sortBy", key: column })}
            onCheckAll={() => dispatch({ type: "selectMany", rows: data.items, on: !allChecked })}
          />
          {rows.map((entry, index) =>
            entry.type === "group" ? (
              // The position is part of the key: the same group can start twice on one page while the previous answer is still on
              // screen (placeholder data), and duplicate keys left orphan header rows behind.
              <GroupRow key={`group-${index}-${entry.key}`} label={entry.label} count={entry.count} totals={entry.totals} />
            ) : (
              <TableRow
                key={entry.row.id}
                row={entry.row}
                columns={columns}
                template={template}
                dense={prefs.dense}
                checked={state.selected[entry.row.id] !== undefined}
                open={state.detail?.id === entry.row.id}
                today={today}
                onCheck={() => dispatch({ type: "toggleSelect", row: entry.row })}
                onOpen={() => dispatch({ type: "openDetail", row: entry.row })}
              />
            ),
          )}
          <div role="row" className="grid items-center gap-2.5 border-t-2 border-[#E3E8EF] bg-[#F8FAFC] py-3 pl-1 pr-3" style={{ gridTemplateColumns: template }}>
            <span role="cell" />
            {columns.map((column) => (
              <span key={column} role="cell" className={cn("text-xs font-semibold", (column === "price" || column === "profit" || column === "margin") && "text-right")}>
                {column === "client" && totals ? `${totals.count} results` : null}
                {column === "price" && totals ? gbp(totals.price) : null}
                {column === "profit" && totals ? gbp(totals.profit) : null}
                {column === "guests" && totals ? `${totals.guests} people` : null}
                {column === "margin" ? footMargin(model.state.filters.kind, totals) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
      {data.total === 0 && <p className="m-0 p-6 text-center text-[#4B5563]" data-testid="state-trip-empty">Nothing matches these filters.</p>}
      <Pager page={state.page} pageSize={model.pageSize} total={data.total} onPage={(page) => dispatch({ type: "setPage", page })} />
    </div>
  );
}
