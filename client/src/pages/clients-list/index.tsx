import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ChevronRight, Pin, Users } from "lucide-react";
import { ListPager } from "@/components/shared/list-pager";
import { useNeonClients } from "@/hooks/queries";
import { useFavorites } from "@/features/favorite/api/use-favorite-queries";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 15;

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
const CARD = "rounded-[18px] border border-[#E3E8EF] bg-white";
const ROW_GRID = "grid items-center gap-2.5 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_24px]";
const PAGE_BUTTON = cn(
  "min-h-9 cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-3 font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50",
  FOCUS,
);

export default function ClientsListPage() {
  const [, navigate] = useLocation();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data: clientsListData } = useNeonClients({
    page,
    limit: PAGE_SIZE,
    search: search.trim() || undefined,
  });

  // Fetched once for the whole list — no per-row favourite lookups.
  const { data: favorites } = useFavorites();
  const pinnedClientIds = useMemo(
    () => new Set((favorites ?? []).filter((f) => f.itemType === "client").map((f) => f.itemId)),
    [favorites],
  );

  const clients = clientsListData?.clients ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm text-[#111827]" data-testid="panel-clients-list">
      <div>
        <h1 className="m-0 text-[28px] font-semibold">Clients</h1>
        <p className="mb-0 mt-1 text-[#4B5563]" data-testid="text-clients-list-count">
          {clientsListData?.total ?? 0} clients
        </p>
      </div>

      <div className={cn(CARD, "p-3")}>
        <label className="flex h-11 min-w-60 items-center gap-2 rounded-xl border border-[#CBD5E1] px-3">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="sr-only">Search clients</span>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search clients..."
            className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none focus-visible:outline-none"
            data-testid="input-clients-list-search"
          />
        </label>
      </div>

      {clients.length === 0 ? (
        <div className={cn(CARD, "p-6 text-center text-[#4B5563]")} data-testid="empty-clients-list">
          <Users className="mx-auto mb-2 h-8 w-8 text-[#CBD5E1]" aria-hidden="true" />
          <p className="m-0">{search ? "No clients match your search" : "No clients found"}</p>
        </div>
      ) : (
        <div className={cn(CARD, "overflow-hidden")}>
          <div className={cn(ROW_GRID, "hidden bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#4B5563] md:grid")} aria-hidden="true">
            <span>Client</span>
            <span>Contact</span>
            <span>Badge</span>
            <span />
          </div>
          {clients.map((client) => {
            const fullName =
              [
                client.title && client.title !== "NULL" ? client.title : "",
                client.firstName,
                client.surename,
              ]
                .filter(Boolean)
                .join(" ") || "Unknown";
            return (
              <button
                key={client.id}
                type="button"
                className={cn(
                  ROW_GRID,
                  "group w-full cursor-pointer border-0 border-t border-[#F1F4F8] bg-white px-3.5 py-[11px] text-left text-sm hover:bg-[#F8FAFC]",
                  FOCUS,
                )}
                data-testid={`card-clients-list-${client.id}`}
                onClick={() => navigate(`/clients/${client.id}`)}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1F4F8] text-sm font-bold text-[#4B5563]">
                    {(client.firstName?.[0] || "?").toUpperCase()}
                  </div>
                  <div
                    className="flex min-w-0 items-center gap-1 font-semibold text-[#111827] underline decoration-[#CBD5E1]"
                    data-testid={`text-clients-list-name-${client.id}`}
                  >
                    <span className="truncate">{fullName}</span>
                    {pinnedClientIds.has(client.id) && (
                      <Pin
                        className="h-2.5 w-2.5 shrink-0 fill-[#F59E0B] text-[#F59E0B]"
                        data-testid={`card-clients-list-pinned-${client.id}`}
                      />
                    )}
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-2 text-[11px] text-[#4B5563]">
                  {client.email && <span className="truncate">{client.email}</span>}
                  {client.email && client.phoneNumber && <span>·</span>}
                  {client.phoneNumber && <span className="shrink-0">{client.phoneNumber}</span>}
                </div>
                <div>
                  {client.badge && (
                    <span
                      className="inline-block whitespace-nowrap rounded-full bg-[#EFF6FF] px-[9px] py-[3px] text-[11px] font-semibold text-[#1D4ED8]"
                      data-testid={`badge-clients-list-${client.id}`}
                    >
                      {client.badge}
                    </span>
                  )}
                </div>
                <ChevronRight className="hidden h-4 w-4 text-[#9CA3AF] transition group-hover:translate-x-0.5 md:block" aria-hidden="true" />
              </button>
            );
          })}
          {clientsListData && clientsListData.totalPages > 1 && (
            <ListPager
              page={page}
              pageSize={PAGE_SIZE}
              total={clientsListData.total}
              onPage={setPage}
              testIdPrefix="clients-list"
              className="border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]"
              buttonClassName={PAGE_BUTTON}
            />
          )}
        </div>
      )}
    </div>
  );
}
