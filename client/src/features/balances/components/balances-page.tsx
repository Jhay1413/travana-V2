import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Search } from "lucide-react";
import { branchFromSearch } from "@/features/departures";
import { useRole } from "@/hooks/use-role";
import { requestErrorMessage } from "@/lib/request-error";
import { useBalanceSummary, useBalancesList } from "../api/use-balances";
import { listTitle } from "../lib/status";
import { bookingFromSearch, searchWithBooking } from "../lib/url";
import { useBalanceActions } from "../state/use-balance-actions";
import { useDebouncedValue, usePageFor } from "../state/use-list-state";
import type { BalanceFilter } from "../types";
import { BalancesList } from "./balances-list";
import { BucketTiles } from "./bucket-tiles";
import { PAGE_FRAME } from "./classes";
import { BalanceDrawer } from "./drawer/balance-drawer";
import { FilterChips } from "./filter-chips";
import { Hero } from "./hero";
import { IsellCheckAllButton } from "./isell-check-all";
import { Notice } from "./notice";

const SEARCH_DEBOUNCE_MS = 300;

/** /agency/balances: who still owes what, how late they are, and the tools to chase, take payment or give more time. */
export function BalancesPage() {
  const [path, navigate] = useLocation();
  const search = useSearch();
  const { orgRole } = useRole();
  // Same people who can edit balances: admins, owners and shop managers.
  const canCheckIsell = orgRole === "org_admin" || orgRole === "platform_admin" || orgRole === "branch_manager";
  const branchId = branchFromSearch(search);
  const openId = bookingFromSearch(search);

  const [filter, setFilter] = useState<BalanceFilter>("all");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const q = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const [page, setPage] = usePageFor([branchId ?? "", filter, agentId ?? "", q.trim()].join("\u0000"));

  const actions = useBalanceActions(branchId);
  const summary = useBalanceSummary(branchId);
  const list = useBalancesList({ filter, agentId, q, branchId, page });

  const openDrawer = (bookingId: string | null) => {
    setConfirming(false);
    navigate(`${path}${searchWithBooking(search, bookingId)}`, { replace: true });
  };

  if (!summary.data) {
    if (summary.isError) {
      return (
        <div className={PAGE_FRAME} data-testid="balances-page">
          <div className="rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-6 text-[#B91C1C]" role="alert" data-testid="balances-error">
            {requestErrorMessage(summary.error, "The balances couldn't be loaded.")}{" "}
            <button type="button" className="cursor-pointer font-semibold underline" onClick={() => void summary.refetch()} data-testid="button-balances-reload">
              Try again
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className={PAGE_FRAME} data-testid="balances-page">
        <p className="py-16 text-center text-[#4B5563]" data-testid="balances-loading">
          Loading balances...
        </p>
      </div>
    );
  }

  const s = summary.data;
  const total = list.data?.total ?? 0;

  return (
    <div className={PAGE_FRAME} data-testid="balances-page">
      <Hero
        summary={s}
        extra={canCheckIsell ? <IsellCheckAllButton /> : null}
        confirming={confirming}
        sending={actions.bulkSending}
        onCancelConfirm={() => setConfirming(false)}
        onBulk={() => {
          if (s.bulkWillSendCount <= 0) return;
          if (!confirming) {
            setConfirming(true);
            return;
          }
          setConfirming(false);
          actions.sendBulk(s.bulkEligibleCount);
        }}
      />
      <BucketTiles summary={s} filter={filter} onFilter={setFilter} />
      {actions.notice ? <Notice notice={actions.notice} testId="balances-notice" /> : null}

      <section aria-labelledby="balances-list-title" className="rounded-[20px] border border-[#E3E8EF] bg-white p-5" data-testid="card-balances">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="balances-list-title" className="m-0 text-[18px] font-semibold" data-testid="text-balances-list-title">
              {listTitle(filter)} <span className="text-[13px] font-medium text-[#4B5563]" data-testid="text-balances-list-count">{total}</span>
            </h2>
            <p className="m-0 mt-0.5 text-[13px] text-[#4B5563]">
              Reminders go 1st, then 2nd, then Final. Record a payment or move the due date from each client&rsquo;s panel.
            </p>
          </div>
          <label className="flex h-[42px] min-w-[240px] items-center gap-2 rounded-[12px] border border-[#CBD5E1] px-3 focus-within:ring-[3px] focus-within:ring-[#F59E0B]">
            <Search aria-hidden className="h-4 w-4 flex-none text-[#4B5563]" />
            <span className="sr-only">Search balances</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search client, ref or destination"
              className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
              data-testid="input-balances-search"
            />
          </label>
        </div>
        <FilterChips summary={s} filter={filter} agentId={agentId} onFilter={setFilter} onAgent={setAgentId} />
        <BalancesList
          data={list.data}
          error={list.error}
          stale={list.isPlaceholderData}
          filter={filter}
          today={s.today}
          openId={openId}
          sendingId={actions.sendingId}
          page={page}
          onPage={setPage}
          onOpen={openDrawer}
          onRemind={actions.sendReminder}
          onRetry={() => void list.refetch()}
        />
      </section>

      {openId ? (
        <BalanceDrawer
          key={openId}
          bookingId={openId}
          today={s.today}
          actions={actions}
          isAdmin={orgRole === "org_admin" || orgRole === "platform_admin"}
          onClose={() => openDrawer(null)}
        />
      ) : null}
    </div>
  );
}
