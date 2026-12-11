import type { ReactNode } from "react";
import { TRIP_SOURCE_LABELS, type TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { TRIP_COLUMNS, type TripColumnKey } from "../../lib/trip-columns";
import { dueText, formatDay, gbp, guestsText, marginText, rowTitle } from "../../lib/trip-format";
import { KindPill, StatusPill } from "../pills";
import { FOCUS } from "../styles";

interface TableRowProps {
  row: TripRow;
  columns: readonly TripColumnKey[];
  template: string;
  dense: boolean;
  checked: boolean;
  open: boolean;
  today: string;
  onCheck: () => void;
  onOpen: () => void;
}

function Sub({ children }: { children: string }) {
  return children ? <span className="block text-[11px] text-[#4B5563]">{children}</span> : null;
}

function cellContent(column: TripColumnKey, row: TripRow, today: string, onOpen: () => void): ReactNode {
  switch (column) {
    case "client":
      return (
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "min-h-8 cursor-pointer border-0 bg-transparent p-0 text-left text-[inherit] font-semibold text-[#111827] underline decoration-[#CBD5E1]",
            FOCUS,
          )}
        >
          {row.clientName}
        </button>
      );
    case "title":
      return rowTitle(row);
    case "status":
      return <StatusPill status={row.status} />;
    case "kind":
      return <KindPill kind={row.kind} />;
    case "travel":
      return (
        <>
          {formatDay(row.travelDate)}
          <Sub>{dueText(row.travelDate, today)}</Sub>
        </>
      );
    case "guests":
      return (
        <>
          {row.guests}
          <Sub>{guestsText(row)}</Sub>
        </>
      );
    case "price":
      return gbp(row.price);
    case "profit":
      return gbp(row.profit);
    case "margin":
      return marginText(row.profit, row.price);
    case "created":
      return formatDay(row.createdAt);
    case "agent":
      return row.agentName ?? "—";
    case "source":
      return row.source ? TRIP_SOURCE_LABELS[row.source] : "—";
    default:
      return null;
  }
}

export function TableRow({ row, columns, template, dense, checked, open, today, onCheck, onOpen }: TableRowProps) {
  return (
    <div
      role="row"
      className={cn(
        "grid items-center gap-2.5 border-t border-[#F1F4F8] pl-1 pr-3",
        dense ? "py-1.5 text-[13px]" : "py-[11px] text-sm",
        open ? "bg-[#FFFBEB]" : checked && "bg-[#F8FAFC]",
      )}
      style={{ gridTemplateColumns: template }}
      data-testid={`row-trip-${row.id}`}
    >
      <span role="cell" className="flex items-center justify-center">
        <input
          type="checkbox"
          checked={checked}
          onChange={onCheck}
          aria-label={`Select ${row.clientName}`}
          className="size-[18px] accent-[#F59E0B]"
          data-testid={`check-trip-${row.id}`}
        />
      </span>
      {columns.map((column) => (
        <span key={column} role="cell" className={cn("min-w-0", TRIP_COLUMNS[column].numeric && "text-right tabular-nums")}>
          {cellContent(column, row, today, onOpen)}
        </span>
      ))}
    </div>
  );
}
