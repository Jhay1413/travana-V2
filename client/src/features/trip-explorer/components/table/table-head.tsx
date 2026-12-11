import { cn } from "@/lib/utils";
import { TRIP_COLUMNS, type TripColumnKey } from "../../lib/trip-columns";
import type { TripSortDir } from "../../lib/trip-query";
import { FOCUS } from "../styles";

interface TableHeadProps {
  columns: readonly TripColumnKey[];
  template: string;
  sort: TripColumnKey;
  dir: TripSortDir;
  allChecked: boolean;
  onSort: (column: TripColumnKey) => void;
  onCheckAll: () => void;
}

export function TableHead({ columns, template, sort, dir, allChecked, onSort, onCheckAll }: TableHeadProps) {
  return (
    <div role="row" className="grid items-center gap-2.5 bg-[#F8FAFC] py-1.5 pl-1 pr-3" style={{ gridTemplateColumns: template }}>
      <span role="columnheader" className="flex items-center justify-center">
        <input
          type="checkbox"
          checked={allChecked}
          onChange={onCheckAll}
          aria-label="Select all on this page"
          className="size-[18px] accent-[#F59E0B]"
          data-testid="check-trip-all"
        />
      </span>
      {columns.map((column) => {
        const on = sort === column;
        const numeric = TRIP_COLUMNS[column].numeric;
        return (
          <span
            key={column}
            role="columnheader"
            aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}
            className={cn(numeric && "text-right")}
          >
            <button
              type="button"
              onClick={() => onSort(column)}
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center gap-1 border-0 bg-transparent py-1.5 text-xs font-semibold",
                on ? "text-[#111827]" : "text-[#4B5563]",
                FOCUS,
              )}
              data-testid={`head-trip-${column}`}
            >
              {TRIP_COLUMNS[column].label}
              <span aria-hidden="true" className="text-[10px] text-[#B45309]">
                {on ? (dir === "asc" ? "▲" : "▼") : ""}
              </span>
            </button>
          </span>
        );
      })}
    </div>
  );
}
