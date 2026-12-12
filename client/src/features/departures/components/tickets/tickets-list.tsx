import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useTicketsPage } from "../../api/use-departures";
import { daysAway, todayKey } from "../../lib/day-labels";
import { normalizeQuery, SEARCH_DEBOUNCE_MS } from "../../lib/list-params";
import { CHECK_STEPS } from "../../lib/stamp";
import { ALL_OPTION, ticketEmpty, ticketStatusLine, type TicketShow } from "../../lib/ticket-rows";
import { useClampPage, useDebouncedValue, usePageFor } from "../../state/use-list-paging";
import type { DepartureCheckKey, DepartureFacets, DepartureRow } from "../../types";
import {
  FilterSelect,
  LIST_CARD,
  ListEmptyState,
  ListError,
  ListHead,
  ListLoading,
  ListPagerBar,
  SearchBox,
  TH,
  TH_CENTER,
  Toolbar,
} from "../shared/list-bits";
import { TicketCard } from "./ticket-card";
import { TicketRow } from "./ticket-row";

/** The Tickets tab: one row per trip with live tick boxes. Searched, filtered and paged on the server. */
export function TicketsList({
  branchId,
  facets,
  onCheck,
}: {
  branchId?: string;
  /** Counts and dropdown options over the whole scope; undefined until they have loaded. */
  facets: DepartureFacets | undefined;
  onCheck: (row: DepartureRow, key: DepartureCheckKey, value: boolean) => void;
}) {
  const narrow = useMediaQuery("(max-width: 860px)");
  const [show, setShow] = useState<TicketShow>("todo");
  const [query, setQuery] = useState("");
  const [operator, setOperator] = useState(ALL_OPTION);
  const today = todayKey();

  const q = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const [page, setPage] = usePageFor([branchId ?? "", show, normalizeQuery(q), operator].join("\u0000"));
  const { data, isError, error, isPlaceholderData, refetch } = useTicketsPage({ branchId, show, q, operator, page });
  useClampPage(data?.total, !isPlaceholderData, page, setPage);

  // The first load shows the spinner; a failed request later keeps the toolbar and shows the error in the list area.
  if (!facets || (!data && !isError)) return <ListLoading />;

  const counts = facets.ticketCounts;
  const shown = data?.rows ?? [];

  return (
    <section className={LIST_CARD} aria-labelledby="tickets-title" data-testid="card-tickets" aria-busy={isPlaceholderData}>
      <ListHead id="tickets-title" title="Tickets" status={ticketStatusLine(counts)} testId="text-tickets-status" />
      <Toolbar>
        <Segmented
          value={show}
          onChange={setShow}
          variant="black"
          label="Show"
          items={[
            { value: "todo", label: `To do ${counts.todo}`, testId: "segment-tickets-todo" },
            { value: "done", label: `Completed ${counts.done}`, testId: "segment-tickets-done" },
            { value: "all", label: `All ${counts.total}`, testId: "segment-tickets-all" },
          ]}
        />
        <SearchBox value={query} onChange={setQuery} placeholder="Search Hays number, client or destination" testId="input-tickets-search" />
        <FilterSelect value={operator} onChange={setOperator} allLabel="All tour operators" options={facets.operators} label="Tour operator" testId="select-tickets-operator" />
      </Toolbar>

      <div className={isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {!data ? (
          <ListError error={error} onRetry={() => void refetch()} retryTestId="button-tickets-retry" />
        ) : shown.length === 0 ? (
          <ListEmptyState empty={ticketEmpty({ show, query: q, operator })} />
        ) : narrow ? (
          <ul className="flex flex-col gap-3">
            {shown.map((r) => (
              <TicketCard key={r.bookingId} row={r} days={daysAway(r.travelDate, today)} onCheck={onCheck} />
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse">
              <caption className="sr-only">Tickets checklist for each departure, sorted by travel date</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>HAY Ref no.</th>
                  <th scope="col" className={TH}>Client name</th>
                  <th scope="col" className={TH}>Travel date</th>
                  <th scope="col" className={TH}>Tour operator</th>
                  <th scope="col" className={TH}>Destination</th>
                  {CHECK_STEPS.map((s) => (
                    <th scope="col" className={TH_CENTER} key={s.key}>
                      {s.label}
                    </th>
                  ))}
                  <th scope="col" className={TH_CENTER}>Completed</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <TicketRow key={r.bookingId} row={r} days={daysAway(r.travelDate, today)} onCheck={onCheck} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.total > 0 && (
        <div className={isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {/* While another list is loading the old numbers stay (dimmed) and the buttons are off; once it has arrived the pager follows the page state. */}
          <ListPagerBar page={isPlaceholderData ? data.page : page} pageSize={data.pageSize} total={data.total} onPage={setPage} busy={isPlaceholderData} testIdPrefix="tickets" />
        </div>
      )}
      <p className="text-[12px] text-social-muted">Completed unlocks once all four checks are ticked. Unticking a check reopens the trip.</p>
    </section>
  );
}
