import { CardNote } from "@/components/shared/card-note";
import { cn } from "@/lib/utils";
import { teamSub, type FilterChip } from "../../lib/team-rows";
import type { TeamRow } from "../../types";
import { Avatar, CARD, FOCUS, RolePills, SEG_GROUP, SegButton, StatusMark } from "./team-bits";

const GRID = "grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_84px] gap-2";

interface TeamTableCardProps {
  rows: TeamRow[];
  total: number;
  /** Position of each person in the full list, so an avatar keeps its colour while filtering. */
  colorIndex: (id: string) => number;
  chips: FilterChip[];
  filter: string;
  onFilter: (key: string) => void;
  query: string;
  onQuery: (q: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  loading: boolean;
  errorMessage: string | null;
}

export function TeamTableCard(p: TeamTableCardProps) {
  return (
    <section aria-labelledby="team" className={cn(CARD, "min-w-0 flex-[1.6_1_640px]")} data-testid="team-table-card">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="team" className="m-0 text-[18px] font-semibold">
            Team
          </h2>
          <p className="mb-0 mt-0.5 text-[#4B5563]" data-testid="team-sub">
            {teamSub(p.rows.length, p.total)}
          </p>
        </div>
        <label className="flex h-11 min-w-[220px] items-center gap-2 rounded-xl border border-[#CBD5E1] px-3">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="sr-only">Search team</span>
          <input
            type="search"
            placeholder="Search by name"
            value={p.query}
            onChange={(e) => p.onQuery(e.target.value)}
            data-testid="team-search"
            className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
          />
        </label>
      </div>

      <div role="group" aria-label="Filter" className={cn(SEG_GROUP, "mt-3.5 w-fit")}>
        {p.chips.map((c) => (
          <SegButton key={c.key} on={p.filter === c.key} onClick={() => p.onFilter(c.key)} testId={`team-filter-${c.key}`}>
            {c.label}
          </SegButton>
        ))}
      </div>

      <div className="mt-3 overflow-x-auto">
        <div role="table" aria-label="Team members" className="min-w-[720px]">
          <div role="row" className={cn(GRID, "px-2 py-1.5 text-[12px] text-[#4B5563]")}>
            <span role="columnheader">Name</span>
            <span role="columnheader">Role</span>
            <span role="columnheader">Works from</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">
              <span className="sr-only">Manage</span>
            </span>
          </div>
          {p.rows.map((r) => {
            const on = r.id === p.selectedId;
            return (
              <div
                key={r.id}
                role="row"
                className={cn(GRID, "items-center rounded-xl border-t border-[#F1F4F8] px-2 py-2.5", on && "bg-[#FFFBEB]")}
                data-testid={`team-row-${r.id}`}
                data-selected={on ? "true" : "false"}
              >
                <div role="cell" className="flex min-w-0 items-center gap-3">
                  <Avatar name={r.name} index={p.colorIndex(r.id)} size={40} />
                  <div className="min-w-0">
                    <b className="block truncate font-semibold" data-testid={`team-name-${r.id}`}>
                      {r.name}
                    </b>
                    <span className="text-[12px] text-[#4B5563]" data-testid={`team-seen-${r.id}`}>
                      {r.seen}
                    </span>
                  </div>
                </div>
                <div role="cell">
                  <RolePills roles={r.roles} testId={`team-role-${r.id}`} />
                </div>
                <div role="cell" className="text-[#374151]" data-testid={`team-works-${r.id}`}>
                  {r.worksFrom}
                </div>
                <div role="cell">
                  <StatusMark status={r.status} testId={`team-status-${r.id}`} />
                </div>
                <div role="cell" className="text-right">
                  <button
                    type="button"
                    onClick={() => p.onSelect(r.id)}
                    aria-label={`Manage ${r.name}`}
                    data-testid={`team-manage-${r.id}`}
                    className={cn(
                      "min-h-[40px] cursor-pointer rounded-[10px] border px-3 text-[13px] font-semibold text-[#1F2937]",
                      FOCUS,
                      on ? "border-[#F59E0B] bg-[#FEF3C7]" : "border-[#CBD5E1] bg-white",
                    )}
                  >
                    Manage
                  </button>
                </div>
              </div>
            );
          })}
          {p.loading && <CardNote testId="team-loading">Loading the team…</CardNote>}
          {p.errorMessage && (
            <CardNote tone="error" testId="team-error">
              {p.errorMessage}
            </CardNote>
          )}
          {!p.loading && !p.errorMessage && p.rows.length === 0 && (
            <p className="m-0 px-2 py-[18px] text-[#4B5563]" data-testid="team-empty">
              No one matches that search.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
