import { useEffect, useRef, useState } from "react";
import { ACTIVITY_CATEGORIES, ACTIVITY_PAGE_SIZE } from "@shared/activity-log/activity-log.contract";
import { ListPager } from "@/components/shared/list-pager";
import { requestErrorMessage } from "@/lib/request-error";
import { useActivityLog, useActivityLogOptions } from "../api/use-activity-log";
import { DATE_PRESETS, DEFAULT_ACTIVITY_FILTERS, withFilter, type ActivityFilters } from "../lib/activity-log-query";
import { ActivityEmpty, ActivityError, ActivityLoading, ActivityTable } from "./activity-table";
import { CARD, CONTROL, OUTLINE_BUTTON, chipClass } from "./styles";

export interface AgencyChoice {
  id: string;
  name: string;
}

interface ActivityLogPanelProps {
  /** Given only to the Super Admin: adds the Agency filter and column. */
  agencies?: AgencyChoice[];
}

const DEBOUNCE_MS = 300;

/** Filters, table, states and pager of the audit log. The agency owner sees their own agency; the Super Admin picks one or all. */
export function ActivityLogPanel({ agencies }: ActivityLogPanelProps) {
  const showAgency = agencies !== undefined;
  const [filters, setFilters] = useState<ActivityFilters>(DEFAULT_ACTIVITY_FILTERS);
  const [searchText, setSearchText] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const log = useActivityLog(filters);
  const options = useActivityLogOptions(filters.orgId);
  const data = log.data;

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const change = (patch: Partial<Omit<ActivityFilters, "page">>) => setFilters((current) => withFilter(current, patch));
  const typeSearch = (text: string) => {
    setSearchText(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => change({ q: text }), DEBOUNCE_MS);
  };
  const people = options.data?.actors ?? [];

  return (
    <div className="space-y-3.5" data-testid="panel-activity">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dates">
        {DATE_PRESETS.map((p) => (
          <button key={p.key} type="button" className={chipClass(filters.preset === p.key)} aria-pressed={filters.preset === p.key} onClick={() => change({ preset: p.key })} data-testid={`chip-activity-date-${p.key}`}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Categories">
        <button type="button" className={chipClass(filters.category === "all")} aria-pressed={filters.category === "all"} onClick={() => change({ category: "all" })} data-testid="chip-activity-category-all">
          All
        </button>
        {ACTIVITY_CATEGORIES.map((category) => (
          <button key={category} type="button" className={chipClass(filters.category === category)} aria-pressed={filters.category === category} onClick={() => change({ category })} data-testid={`chip-activity-category-${category}`}>
            {category}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {showAgency && (
          <select aria-label="Agency" className={CONTROL} value={filters.orgId} onChange={(e) => change({ orgId: e.target.value, actorId: "" })} data-testid="select-activity-agency">
            <option value="">All agencies</option>
            {agencies.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        )}
        <select aria-label="Person" className={CONTROL} value={filters.actorId} onChange={(e) => change({ actorId: e.target.value })} data-testid="select-activity-person">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <label className="flex h-11 min-w-60 items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={searchText}
            onChange={(e) => typeSearch(e.target.value)}
            placeholder="Search what happened"
            aria-label="Search the audit log"
            className="w-full border-0 bg-transparent text-[13px] outline-none"
            data-testid="input-activity-search"
          />
        </label>
      </div>

      {!data && log.isError && <ActivityError message={requestErrorMessage(log.error, "The audit log could not be loaded.")} onRetry={() => void log.refetch()} />}
      {!data && !log.isError && <ActivityLoading />}
      {data && (
        <div className={`${CARD} overflow-hidden`}>
          {data.items.length === 0 ? <ActivityEmpty /> : <ActivityTable items={data.items} showAgency={showAgency} />}
          <ListPager
            page={data.page}
            pageSize={data.pageSize || ACTIVITY_PAGE_SIZE}
            total={data.total}
            onPage={(page) => setFilters((current) => ({ ...current, page }))}
            testIdPrefix="activity"
            className="border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]"
            buttonClassName={`${OUTLINE_BUTTON} min-h-9 rounded-[10px] px-3`}
            disabled={log.isFetching}
          />
        </div>
      )}
    </div>
  );
}
