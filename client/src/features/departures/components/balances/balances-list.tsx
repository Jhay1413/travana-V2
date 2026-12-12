import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useBalancesPage } from "../../api/use-departures";
import { balanceEmpty, balanceStatusLine, type BalanceShow } from "../../lib/balance-rows";
import { daysAway, todayKey } from "../../lib/day-labels";
import { normalizeQuery, SEARCH_DEBOUNCE_MS } from "../../lib/list-params";
import { ALL_OPTION } from "../../lib/ticket-rows";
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
import { BalanceCard, BalanceRow } from "./balance-row";

/** The Balances tab: one row per upcoming booking with a Fully paid tick; balance due now first, then soonest departure. */
export function BalancesList({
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
  const [show, setShow] = useState<BalanceShow>("unpaid");
  const [query, setQuery] = useState("");
  const [supplier, setSupplier] = useState(ALL_OPTION);
  const today = todayKey();

  const q = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const [page, setPage] = usePageFor([branchId ?? "", show, normalizeQuery(q), supplier].join("\u0000"));
  const { data, isError, error, isPlaceholderData, refetch } = useBalancesPage({ branchId, show, q, supplier, page });
  useClampPage(data?.total, !isPlaceholderData, page, setPage);

  // The first load shows the spinner; a failed request later keeps the toolbar and shows the error in the list area.
  if (!facets || (!data && !isError)) return <ListLoading />;

  const counts = facets.balanceCounts;
  const shown = data?.rows ?? [];

  return (
    <section className={LIST_CARD} aria-labelledby="balances-title" data-testid="card-balances" aria-busy={isPlaceholderData}>
      <ListHead id="balances-title" title="Balances" status={balanceStatusLine(counts)} testId="text-balances-status" />
      <Toolbar>
        <Segmented
          value={show}
          onChange={setShow}
          variant="black"
          label="Show"
          items={[
            { value: "unpaid", label: `Not paid ${counts.unpaid}`, testId: "segment-balances-unpaid" },
            { value: "paid", label: `Fully paid ${counts.paid}`, testId: "segment-balances-paid" },
            { value: "all", label: `All ${counts.total}`, testId: "segment-balances-all" },
          ]}
        />
        <SearchBox value={query} onChange={setQuery} placeholder="Search HAY ref, passenger or destination" testId="input-balances-search" />
        <FilterSelect value={supplier} onChange={setSupplier} allLabel="All suppliers" options={facets.suppliers} label="Supplier" testId="select-balances-supplier" />
      </Toolbar>

      <div className={isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {!data ? (
          <ListError error={error} onRetry={() => void refetch()} retryTestId="button-balances-retry" />
        ) : shown.length === 0 ? (
          <ListEmptyState empty={balanceEmpty({ show, query: q, supplier })} />
        ) : narrow ? (
          <ul className="flex flex-col gap-3">
            {shown.map((r) => (
              <BalanceCard key={r.bookingId} row={r} days={daysAway(r.travelDate, today)} onCheck={onCheck} />
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse">
              <caption className="sr-only">Balances for each booking, balance due now first, then by departure date</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>HAY Ref no.</th>
                  <th scope="col" className={TH}>Departure date</th>
                  <th scope="col" className={TH}>Lead passenger</th>
                  <th scope="col" className={TH}>Destination</th>
                  <th scope="col" className={TH}>Supplier</th>
                  <th scope="col" className={TH_CENTER}>Fully paid</th>
                  <th scope="col" className={TH}>Last change</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <BalanceRow key={r.bookingId} row={r} days={daysAway(r.travelDate, today)} onCheck={onCheck} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.total > 0 && (
        <div className={isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {/* While another list is loading the old numbers stay (dimmed) and the buttons are off; once it has arrived the pager follows the page state. */}
          <ListPagerBar page={isPlaceholderData ? data.page : page} pageSize={data.pageSize} total={data.total} onPage={setPage} busy={isPlaceholderData} testIdPrefix="balances" />
        </div>
      )}
    </section>
  );
}
