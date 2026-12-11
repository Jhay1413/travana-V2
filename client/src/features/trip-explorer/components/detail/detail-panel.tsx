import { Link } from "wouter";
import { TRIP_SOURCE_LABELS, type TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { dealTypeHref } from "@/lib/deal-links";
import { cn } from "@/lib/utils";
import { formatDay, gbp, guestsText, marginText, nightsText, rowTitle } from "../../lib/trip-format";
import { KIND_META } from "../../lib/trip-status";
import { KindPill, StatusPill } from "../pills";
import { AMBER_BUTTON, FOCUS, OUTLINE_BUTTON } from "../styles";

interface DetailPanelProps {
  row: TripRow;
  onClose: () => void;
}

function facts(row: TripRow): Array<{ key: string; label: string; value: string }> {
  return [
    { key: "travel", label: "Travel date", value: formatDay(row.travelDate) },
    { key: "nights", label: "Nights", value: nightsText(row.nights) },
    { key: "guests", label: "Guests", value: guestsText(row) },
    { key: "price", label: "Price", value: gbp(row.price) },
    { key: "profit", label: "Profit", value: gbp(row.profit) },
    { key: "margin", label: "Margin", value: marginText(row.profit, row.price) },
    { key: "created", label: "Created", value: formatDay(row.createdAt) },
    { key: "agent", label: "Agent", value: row.agentName ?? "—" },
    { key: "source", label: "Came in by", value: row.source ? TRIP_SOURCE_LABELS[row.source] : "—" },
    { key: "destination", label: "Destination", value: row.destination ?? "—" },
  ];
}

const LINK_BASE = "inline-flex h-11 items-center rounded-xl no-underline";

/** The right-hand panel for one row. No reminder button: this page never sends messages. */
export function DetailPanel({ row, onClose }: DetailPanelProps) {
  const dealHref = dealTypeHref(row.kind, row.entityId, row.clientId);
  return (
    <aside
      aria-labelledby="trip-detail-title"
      className="fixed bottom-0 right-0 top-0 z-40 box-border flex w-[380px] max-w-full flex-col gap-3.5 overflow-y-auto border-l border-[#E3E8EF] bg-white p-[22px] shadow-[-12px_0_32px_rgba(15,27,46,.18)]"
      data-testid="panel-trip-detail"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          <KindPill kind={row.kind} />
          <StatusPill status={row.status} />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className={cn("grid size-10 flex-none cursor-pointer place-items-center rounded-full border border-[#E3E8EF] bg-white", FOCUS)}
          data-testid="button-trip-detail-close"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      <div>
        <h2 id="trip-detail-title" className="m-0 text-[19px] font-semibold">
          {row.clientName}
        </h2>
        <div className="mt-0.5 text-[13px] text-[#374151]">{rowTitle(row)}</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {facts(row).map((fact) => (
          <div key={fact.key} className="rounded-[10px] bg-[#F5F7FA] px-[11px] py-[9px]" data-testid={`fact-trip-${fact.key}`}>
            <div className="text-[11px] text-[#4B5563]">{fact.label}</div>
            <div className="mt-px text-[13px] font-semibold">{fact.value}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {row.clientId && (
          <Link href={`/clients/${row.clientId}`} className={cn(AMBER_BUTTON, LINK_BASE, "px-4")} data-testid="link-trip-open-client">
            Open client
          </Link>
        )}
        <Link href={dealHref} className={cn(OUTLINE_BUTTON, LINK_BASE, "px-3.5")} data-testid="link-trip-open-deal">
          Open {KIND_META[row.kind].label.toLowerCase()}
        </Link>
      </div>
    </aside>
  );
}
