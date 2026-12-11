import type { TripGroupKey } from "@shared/trip-explorer/trip-explorer.contract";
import { optionalColumns, TRIP_COLUMNS, type TripColumnKey } from "../../lib/trip-columns";
import { GROUP_OPTIONS } from "../../lib/trip-groups";
import { FOCUS, chipClass } from "../styles";
import { cn } from "@/lib/utils";

interface TableOptionsProps {
  groupBy: TripGroupKey;
  columns: readonly TripColumnKey[];
  dense: boolean;
  showAgents: boolean;
  onGroup: (key: TripGroupKey) => void;
  onToggleColumn: (column: TripColumnKey) => void;
  onToggleDense: () => void;
}

/** "Group by", "Columns" and "Compact rows": only shown with the table layout. */
export function TableOptions(props: TableOptionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-3.5 text-xs">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <b className="font-semibold text-[#374151]">Group by</b>
        {GROUP_OPTIONS.filter((g) => props.showAgents || g.key !== "agent").map((g) => (
          <button
            key={g.key}
            type="button"
            aria-pressed={props.groupBy === g.key}
            onClick={() => props.onGroup(g.key)}
            className={chipClass(props.groupBy === g.key)}
            data-testid={`chip-trip-group-${g.key}`}
          >
            {g.label}
          </button>
        ))}
      </span>
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <b className="font-semibold text-[#374151]">Columns</b>
        {optionalColumns(props.showAgents).map((column) => {
          const on = props.columns.includes(column);
          return (
            <button
              key={column}
              type="button"
              aria-pressed={on}
              onClick={() => props.onToggleColumn(column)}
              className={chipClass(on)}
              data-testid={`chip-trip-col-${column}`}
            >
              {TRIP_COLUMNS[column].label}
            </button>
          );
        })}
      </span>
      <button
        type="button"
        aria-pressed={props.dense}
        onClick={props.onToggleDense}
        className={cn("min-h-8 cursor-pointer rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold", FOCUS)}
        data-testid="button-trip-dense"
      >
        {props.dense ? "Roomy rows" : "Compact rows"}
      </button>
    </div>
  );
}
