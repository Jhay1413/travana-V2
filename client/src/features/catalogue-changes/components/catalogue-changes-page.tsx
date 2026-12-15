import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ListPager } from "@/components/shared/list-pager";
import { cn } from "@/lib/utils";
import { londonDayKey, addDaysToKey } from "@/lib/london-day";
import { platformAdminApi } from "@/features/platform-admin";
import { useQuery } from "@tanstack/react-query";
import { CATALOGUE_PAGE_SIZE, type CatalogueAction, type CatalogueChange, type CatalogueChangeFilters } from "../types";
import { useCatalogueChanges, useCatalogueTables } from "../api/use-catalogue-changes";
import { ACTION_LABEL, formatUkWhen, summariseChanges } from "../lib/format-changes";

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
const CARD = "rounded-[18px] border border-[#E3E8EF] bg-white";
const CONTROL = cn("min-h-9 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#111827]", FOCUS);
const OUTLINE_BUTTON = cn("cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50", FOCUS);
const GRID = "grid items-center gap-2.5 grid-cols-[150px_minmax(0,1.6fr)_90px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_70px]";

type Preset = "all" | "today" | "7d" | "30d";
const PRESETS: { key: Preset; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
];

function presetRange(preset: Preset): { dateFrom: string; dateTo: string } {
  const today = londonDayKey(new Date());
  if (preset === "today") return { dateFrom: today, dateTo: today };
  if (preset === "7d") return { dateFrom: addDaysToKey(today, -6), dateTo: today };
  if (preset === "30d") return { dateFrom: addDaysToKey(today, -29), dateTo: today };
  return { dateFrom: "", dateTo: "" };
}

const EMPTY_FILTERS: CatalogueChangeFilters = { tableKey: "", action: "", orgId: "", dateFrom: "", dateTo: "", search: "", page: 1 };

const ACTION_PILL: Record<CatalogueAction, string> = {
  create: "bg-[#DCFCE7] text-[#166534]",
  update: "bg-[#FEF3C7] text-[#92400E]",
  delete: "bg-[#FEE2E2] text-[#991B1B]",
};

function chipClass(on: boolean): string {
  return cn(
    "min-h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold",
    on ? "border-[#111827] bg-[#111827] text-white" : "border-[#CBD5E1] bg-white text-[#374151]",
    FOCUS,
  );
}

export function CatalogueChangesPage() {
  const [filters, setFilters] = useState<CatalogueChangeFilters>(EMPTY_FILTERS);
  const [preset, setPreset] = useState<Preset>("all");
  const [searchText, setSearchText] = useState("");
  const tables = useCatalogueTables();
  const orgs = useQuery({ queryKey: ["catalogue-changes", "agencies"], queryFn: () => platformAdminApi.listOrgs(), staleTime: 5 * 60_000 });
  const changes = useCatalogueChanges(filters);

  // Wait for the typing to settle before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText ? f : { ...f, search: searchText, page: 1 })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const patch = (next: Partial<CatalogueChangeFilters>) => setFilters((f) => ({ ...f, ...next, page: next.page ?? 1 }));
  const choosePreset = (p: Preset) => {
    setPreset(p);
    patch(presetRange(p));
  };
  const addedThisWeek = () => {
    setPreset("7d");
    patch({ ...presetRange("7d"), action: "create" });
  };
  const rows = changes.data?.rows ?? [];
  const total = changes.data?.total ?? 0;
  const tableLabel = (key: string) => tables.data?.find((t) => t.slug === key)?.label ?? key;

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 p-4 text-[#111827] md:p-6" data-testid="page-catalogue-changes">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <h1 className="m-0 text-[28px] font-semibold">Catalogue changes</h1>
          <p className="mb-0 mt-1 text-[#4B5563]" data-testid="text-catalogue-subtitle">
            Hotels, resorts and other shared entries added or edited by any agency.
          </p>
        </div>
        <button
          type="button"
          onClick={addedThisWeek}
          className={cn("inline-flex h-11 items-center rounded-xl border-0 bg-[#F59E0B] px-4 font-bold text-[#111827]", FOCUS)}
          data-testid="button-catalogue-added-week"
        >
          Added this week
        </button>
      </div>

      <div className={cn(CARD, "flex flex-col gap-3 p-3.5")}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search by name"
            aria-label="Search by name"
            className={cn(CONTROL, "w-56")}
            data-testid="input-catalogue-search"
          />
          <select
            value={filters.tableKey}
            onChange={(e) => patch({ tableKey: e.target.value })}
            aria-label="Type"
            className={CONTROL}
            data-testid="select-catalogue-type"
          >
            <option value="">All types</option>
            {(tables.data ?? []).map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={filters.orgId}
            onChange={(e) => patch({ orgId: e.target.value })}
            aria-label="Agency"
            className={CONTROL}
            data-testid="select-catalogue-agency"
          >
            <option value="">All agencies</option>
            {(orgs.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#4B5563]">Action</span>
          <button type="button" className={chipClass(filters.action === "")} onClick={() => patch({ action: "" })} data-testid="chip-catalogue-action-all">
            All
          </button>
          {(["create", "update", "delete"] as const).map((a) => (
            <button
              key={a}
              type="button"
              className={chipClass(filters.action === a)}
              onClick={() => patch({ action: a })}
              data-testid={`chip-catalogue-action-${a}`}
            >
              {ACTION_LABEL[a]}
            </button>
          ))}
          <span className="ml-3 text-xs font-semibold text-[#4B5563]">When</span>
          {PRESETS.map((p) => (
            <button key={p.key} type="button" className={chipClass(preset === p.key)} onClick={() => choosePreset(p.key)} data-testid={`chip-catalogue-when-${p.key}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {changes.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#B91C1C]" data-testid="state-catalogue-error">
          <span className="font-semibold">The changes could not be loaded.</span>
          <button type="button" onClick={() => void changes.refetch()} className={cn("min-h-9 cursor-pointer rounded-[10px] border border-[#FECACA] bg-white px-3 font-semibold text-[#B91C1C]", FOCUS)}>
            Try again
          </button>
        </div>
      ) : changes.isLoading ? (
        <div role="status" className={cn(CARD, "p-6 text-center text-[#4B5563]")} data-testid="state-catalogue-loading">
          Loading…
        </div>
      ) : rows.length === 0 ? (
        <p className={cn(CARD, "m-0 p-6 text-center text-[#4B5563]")} data-testid="state-catalogue-empty">
          No changes match these filters.
        </p>
      ) : (
        <div className={cn(CARD, "overflow-x-auto")} role="table" aria-label="Catalogue changes" data-testid="table-catalogue-changes">
          <div className="min-w-[980px]">
            <div role="row" className={cn(GRID, "bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#4B5563]")}>
              {["When", "What", "Action", "By", "Agency", "Changes", ""].map((h) => (
                <span key={h || "open"} role="columnheader">
                  {h}
                </span>
              ))}
            </div>
            {rows.map((row) => (
              <ChangeRow key={row.id} row={row} typeLabel={tableLabel(row.tableKey)} />
            ))}
          </div>
          <ListPager
            page={filters.page}
            pageSize={CATALOGUE_PAGE_SIZE}
            total={total}
            onPage={(page) => patch({ page })}
            testIdPrefix="catalogue"
            className="border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]"
            buttonClassName={cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3")}
          />
        </div>
      )}
    </div>
  );
}

function ChangeRow({ row, typeLabel }: { row: CatalogueChange; typeLabel: string }) {
  const summary = summariseChanges(row);
  const name = row.entityLabel ?? "(no name)";
  const openHref = `/settings/${row.tableKey}?q=${encodeURIComponent(row.entityLabel ?? "")}`;
  return (
    <div role="row" className={cn(GRID, "border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px]")} data-testid={`row-catalogue-${row.id}`}>
      <span role="cell" className="text-[#4B5563]">{formatUkWhen(row.createdAt)}</span>
      <span role="cell" className="min-w-0">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block truncate text-xs text-[#4B5563]">{typeLabel}</span>
      </span>
      <span role="cell">
        <span className={cn("inline-block whitespace-nowrap rounded-full px-[9px] py-[3px] text-[11px] font-semibold", ACTION_PILL[row.action])}>
          {ACTION_LABEL[row.action]}
        </span>
      </span>
      <span role="cell" className="truncate">{row.actorName ?? "—"}</span>
      <span role="cell" className="truncate">{row.orgName ?? "—"}</span>
      <span role="cell" className="text-[#374151]">{summary || "—"}</span>
      <span role="cell" className="text-right">
        {row.action === "delete" ? null : (
          <Link href={openHref} className={cn("font-semibold text-[#B45309] underline", FOCUS)} data-testid={`link-catalogue-open-${row.id}`}>
            Open
          </Link>
        )}
      </span>
    </div>
  );
}
