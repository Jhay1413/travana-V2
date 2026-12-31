import { ListPager } from "@/components/shared/list-pager";
import { requestErrorMessage } from "@/lib/request-error";
import { PAGE_SIZE } from "../api/balances.api";
import { emptyText } from "../lib/status";
import type { BalanceFilter, BalancePage, BalanceRow as BalanceRowModel, ReminderStage } from "../types";
import { BalanceRow } from "./balance-row";
import { FOCUS, ROW_GRID } from "./classes";

interface BalancesListProps {
  data: BalancePage | undefined;
  error: unknown;
  stale: boolean;
  filter: BalanceFilter;
  /** Dates, an agent or a search are applied. */
  narrowed: boolean;
  today: string;
  openId: string | null;
  sendingId: string | null;
  /** Offers "Check iSell" on each owing row. */
  canCheckIsell: boolean;
  page: number;
  onPage: (page: number) => void;
  onOpen: (bookingId: string) => void;
  onRemind: (row: BalanceRowModel, stage: ReminderStage) => void;
  onRetry: () => void;
}

const PAGER_BUTTON = `min-h-[36px] cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#374151] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

/** The table: header row, one row per booking, the empty message and the pager. */
export function BalancesList({ data, error, stale, filter, narrowed, today, openId, sendingId, canCheckIsell, page, onPage, onOpen, onRemind, onRetry }: BalancesListProps) {
  if (!data) {
    if (error) {
      return (
        <div className="mt-3.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-[13px] text-[#B91C1C]" role="alert" data-testid="balances-list-error">
          {requestErrorMessage(error, "The balances couldn't be loaded.")}{" "}
          <button type="button" onClick={onRetry} className={`cursor-pointer font-semibold underline ${FOCUS}`} data-testid="button-balances-retry">
            Try again
          </button>
        </div>
      );
    }
    return <p className="mt-3.5 py-6 text-center text-[#4B5563]" data-testid="balances-list-loading">Loading balances...</p>;
  }

  return (
    <div className={stale ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={stale}>
      <div className="mt-2.5 overflow-x-auto">
        <div role="table" aria-label="Balances" className="min-w-[1130px]" data-testid="balances-table">
          <div role="row" className="grid gap-3 p-1.5 text-[12px] text-[#4B5563]" style={{ gridTemplateColumns: ROW_GRID }}>
            <span role="columnheader">Client and booking</span>
            <span role="columnheader">Agent</span>
            <span role="columnheader">Departs</span>
            <span role="columnheader">Balance due</span>
            <span role="columnheader" className="text-right">Still to pay</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Chase</span>
          </div>
          {data.rows.map((r) => (
            <BalanceRow key={r.bookingId} row={r} today={today} open={openId === r.bookingId} sending={sendingId === r.bookingId} canCheckIsell={canCheckIsell} onOpen={onOpen} onRemind={onRemind} />
          ))}
        </div>
      </div>
      {data.rows.length === 0 ? (
        <p className="mx-1.5 my-3.5 rounded-[12px] bg-[#ECFDF5] p-3.5 font-semibold text-[#047857]" data-testid="balances-empty">
          {emptyText(filter, narrowed)}
        </p>
      ) : null}
      {data.total > PAGE_SIZE ? (
        <ListPager
          page={page}
          pageSize={PAGE_SIZE}
          total={data.total}
          onPage={onPage}
          testIdPrefix="balances"
          disabled={stale}
          className="mt-3 border-t border-[#F1F4F8] px-1.5 pt-3 text-[12px] text-[#4B5563]"
          buttonClassName={PAGER_BUTTON}
        />
      ) : null}
    </div>
  );
}
