import { useEffect, useState } from "react";
import { ListPager } from "@/components/shared/list-pager";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/features/social";
import { cn } from "@/lib/utils";
import { CommunityImportJson } from "./community-import-json";
import { useAdminCommunityPosts, useSetCommunityStatus } from "../api/use-community-queries";
import { communityPriceLabel, communitySubtitle } from "../lib/community-card";
import { adminStatusLabel, nextAdminStatus } from "../lib/admin-status";
import type { AdminCommunityPost, CommunityAdminStatus } from "../types";

const PAGE_SIZE = 25;
const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
const CARD = "rounded-[18px] border border-[#E3E8EF] bg-white";
const CONTROL = cn("min-h-9 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#111827]", FOCUS);
const OUTLINE_BUTTON = cn("cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50", FOCUS);
const GRID = "grid items-center gap-2.5 grid-cols-[120px_minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_120px_80px_100px_100px]";

const STATUS_PILL: Record<CommunityAdminStatus, string> = {
  active: "bg-[#DCFCE7] text-[#166534]",
  hidden: "bg-[#FEF3C7] text-[#92400E]",
  withdrawn: "bg-[#FEE2E2] text-[#991B1B]",
};

function formatCreated(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** Super Admin: every Community post with its status, a search box, and Hide / Unhide. */
export function AdminCommunityPage() {
  const { toast } = useToast();
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const list = useAdminCommunityPosts({ page, pageSize: PAGE_SIZE, search });
  const setStatus = useSetCommunityStatus();

  // Wait for the typing to settle before asking the server.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = searchText.trim();
      if (next === search) return;
      setSearch(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText, search]);

  const rows = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  const toggle = async (row: AdminCommunityPost) => {
    const next = nextAdminStatus(row.status);
    if (!next || busyId) return;
    setBusyId(row.id);
    try {
      await setStatus.mutateAsync({ id: row.id, status: next });
      toast({ title: next === "hidden" ? "Post hidden from every agency" : "Post is visible again" });
    } catch (err) {
      toast({ title: "Could not change the post", description: errorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 p-4 text-[#111827] md:p-6" data-testid="page-admin-community-posts">
      <div>
        <h1 className="m-0 text-[28px] font-semibold">Community posts</h1>
        <p className="mb-0 mt-1 text-[#4B5563]">Deals shared with every agency. Hide one to take it off all boards.</p>
      </div>

      <div className={cn(CARD, "flex flex-wrap items-center gap-2 p-3.5")}>
        <input
          type="search"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Search title, hotel, destination"
          aria-label="Search community posts"
          className={cn(CONTROL, "w-72")}
          data-testid="input-admin-community-search"
        />
        <span className="ml-auto">
          <CommunityImportJson />
        </span>
      </div>

      {list.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#B91C1C]" data-testid="state-admin-community-error">
          <span className="font-semibold">The posts could not be loaded.</span>
          <button type="button" onClick={() => void list.refetch()} className={cn("min-h-9 cursor-pointer rounded-[10px] border border-[#FECACA] bg-white px-3 font-semibold text-[#B91C1C]", FOCUS)}>
            Try again
          </button>
        </div>
      ) : list.isLoading ? (
        <div role="status" className={cn(CARD, "p-6 text-center text-[#4B5563]")} data-testid="state-admin-community-loading">
          Loading…
        </div>
      ) : rows.length === 0 ? (
        <p className={cn(CARD, "m-0 p-6 text-center text-[#4B5563]")} data-testid="state-admin-community-empty">
          {search ? "No posts match this search." : "No community deals yet."}
        </p>
      ) : (
        <div className={cn(CARD, "overflow-x-auto")} role="table" aria-label="Community posts" data-testid="table-admin-community-posts">
          <div className="min-w-[980px]">
            <div role="row" className={cn(GRID, "bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#4B5563]")}>
              {["Date", "Deal", "Destination", "Operator", "Price", "Added by", "Status", ""].map((h) => (
                <span key={h || "action"} role="columnheader">
                  {h}
                </span>
              ))}
            </div>
            {rows.map((row) => (
              <div key={row.id} role="row" className={cn(GRID, "border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px]")} data-testid={`row-admin-community-${row.id}`}>
                <span role="cell" className="text-[#4B5563]">{formatCreated(row.createdAt)}</span>
                <span role="cell" className="min-w-0">
                  <span className="block truncate font-semibold">{row.title || "Untitled"}</span>
                  <span className="block truncate text-xs text-[#4B5563]">{row.hotelName ?? communitySubtitle(row)}</span>
                  {row.creatorName && <span className="block truncate text-xs text-[#4B5563]" data-testid={`text-admin-community-creator-${row.id}`}>By {row.creatorName}</span>}
                </span>
                <span role="cell" className="truncate">{[row.country, row.destination].filter(Boolean).join(", ") || "—"}</span>
                <span role="cell" className="truncate">{row.tourOperator ?? "—"}</span>
                <span role="cell">{communityPriceLabel(row)}</span>
                <span role="cell" data-testid={`text-admin-community-added-${row.id}`}>{row.addedCount}</span>
                <span role="cell">
                  <span className={cn("inline-block whitespace-nowrap rounded-full px-[9px] py-[3px] text-[11px] font-semibold", STATUS_PILL[row.status])} data-testid={`status-admin-community-${row.id}`}>
                    {adminStatusLabel(row.status)}
                  </span>
                </span>
                <span role="cell" className="text-right">
                  {row.status !== "withdrawn" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void toggle(row)}
                      className={cn(OUTLINE_BUTTON, "min-h-8 rounded-[10px] px-3 text-xs")}
                      data-testid={`button-admin-community-toggle-${row.id}`}
                    >
                      {row.status === "hidden" ? "Unhide" : "Hide"}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
          <ListPager
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPage={setPage}
            disabled={list.isPlaceholderData}
            testIdPrefix="admin-community"
            className="border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]"
            buttonClassName={cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3")}
          />
        </div>
      )}
    </div>
  );
}
