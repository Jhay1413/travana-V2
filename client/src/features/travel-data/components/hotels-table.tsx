import { cn } from "@/lib/utils";
import { useTravelHotels, useTravelTypes } from "../api/use-travel-data";
import { HOTEL_FILTER_CHIPS, missingDetails, starsText } from "../lib/travel-data";
import type { TravelHotelFilter, TravelHotelRow } from "../types";
import { CARD_CLASS, Chip, StatusPill } from "./travel-ui";

const ROW_GRID =
  "grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_70px_minmax(0,1fr)_minmax(0,1fr)_80px_90px_70px] gap-2.5";

interface HotelsTableProps {
  canEdit: boolean;
  filter: TravelHotelFilter;
  page: number;
  onFilter: (filter: TravelHotelFilter) => void;
  onPage: (page: number) => void;
  onOpen: (hotel: TravelHotelRow) => void;
}

function whereOf(h: TravelHotelRow): string {
  return [h.resortName, h.destinationName, h.countryName].filter((x): x is string => !!x).join(", ");
}

export function HotelsTable({ canEdit, filter, page, onFilter, onPage, onOpen }: HotelsTableProps) {
  const hotels = useTravelHotels({ filter, search: "", page }, true);
  const boards = useTravelTypes("board-basis");
  const rooms = useTravelTypes("room-types");
  const boardName = new Map((boards.data ?? []).map((b) => [b.id, b.code || b.name]));
  const roomName = new Map((rooms.data ?? []).map((r) => [r.id, r.name]));
  const rows = hotels.data?.rows ?? [];
  const total = hotels.data?.total ?? 0;
  const pageSize = hotels.data?.pageSize ?? 50;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section aria-label="All hotels" className={cn(CARD_CLASS, "p-4")} data-testid="travel-hotels-table">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        {HOTEL_FILTER_CHIPS.map((chip) => (
          <Chip key={chip.key} on={filter === chip.key} onClick={() => onFilter(chip.key)} testId={`chip-hotel-filter-${chip.key}`}>
            {chip.label}
          </Chip>
        ))}
        <span className="ml-auto text-xs text-[#4B5563]" data-testid="text-hotels-total">
          {hotels.isFetching && !hotels.data ? "Loading…" : `${total} ${total === 1 ? "hotel" : "hotels"}`}
        </span>
      </div>
      <div className="overflow-x-auto">
        <div role="table" aria-label="Hotels" className="min-w-[900px]">
          <div role="row" className={cn(ROW_GRID, "px-1.5 py-2 text-xs text-[#4B5563]")}>
            <span role="columnheader">Hotel</span>
            <span role="columnheader">Where</span>
            <span role="columnheader">Stars</span>
            <span role="columnheader">Boards</span>
            <span role="columnheader">Rooms</span>
            <span role="columnheader" className="text-right">Quotes</span>
            <span role="columnheader">Status</span>
            <span role="columnheader" />
          </div>
          {hotels.isError ? (
            <p className="px-1.5 py-3 text-[13px] font-semibold text-[#B91C1C]" data-testid="text-hotels-error">
              Couldn’t load the hotels. Try again.
            </p>
          ) : null}
          {!hotels.isError && hotels.data && rows.length === 0 ? (
            <p className="px-1.5 py-3 text-[13px] text-[#4B5563]" data-testid="text-hotels-empty">
              No hotels match this filter.
            </p>
          ) : null}
          {rows.map((h) => {
            const gaps = missingDetails(h);
            const boardText = h.boardBasisIds.map((id) => boardName.get(id)).filter((x): x is string => !!x).join(", ");
            const roomText = h.roomTypeIds.map((id) => roomName.get(id)).filter((x): x is string => !!x).join(", ");
            return (
              <div key={h.id} role="row" className={cn(ROW_GRID, "items-center border-t border-[#F1F4F8] px-1.5 py-2.5")} data-testid={`row-hotel-${h.id}`}>
                <span role="cell"><b className="font-semibold">{h.name}</b></span>
                <span role="cell" className="text-xs text-[#374151]">{whereOf(h)}</span>
                <span role="cell" className={cn("text-[13px]", h.starRating ? "text-[#B45309]" : "text-[#B91C1C]")}>
                  {h.starRating ? starsText(h.starRating) : "Missing"}
                </span>
                <span role="cell" className={cn("text-xs", h.boardBasisIds.length ? "text-[#374151]" : "text-[#B91C1C]")}>
                  {h.boardBasisIds.length ? boardText || `${h.boardBasisIds.length}` : "Missing"}
                </span>
                <span role="cell" className={cn("text-xs", h.roomTypeIds.length ? "text-[#374151]" : "text-[#B91C1C]")}>
                  {h.roomTypeIds.length ? roomText || `${h.roomTypeIds.length}` : "Missing"}
                </span>
                <span
                  role="cell"
                  className="text-right text-[13px]"
                  title={`${h.usage.quotes} quotes, ${h.usage.bookings} bookings, ${h.usage.enquiries} enquiries`}
                >
                  {h.usage.quotes}
                </span>
                <span role="cell">
                  <StatusPill tone={!h.isActive ? "hidden" : gaps.length ? "needs" : "complete"}>
                    {!h.isActive ? "Hidden" : gaps.length ? "Needs details" : "Complete"}
                  </StatusPill>
                </span>
                <span role="cell">
                  <button
                    type="button"
                    onClick={() => onOpen(h)}
                    aria-label={`${canEdit ? "Edit" : "View"} ${h.name}`}
                    data-testid={`button-open-hotel-${h.id}`}
                    className="min-h-9 cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold"
                  >
                    {canEdit ? "Edit" : "View"}
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {pageCount > 1 ? (
        <div className="mt-3 flex items-center justify-end gap-3 text-xs text-[#4B5563]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
            className="cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
            data-testid="button-hotels-table-prev"
          >
            Previous
          </button>
          <span data-testid="text-hotels-table-page">
            Page {page} of {pageCount}
          </span>
          <button
            type="button"
            disabled={page >= pageCount}
            onClick={() => onPage(page + 1)}
            className="cursor-pointer rounded-[10px] border border-[#CBD5E1] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
            data-testid="button-hotels-table-next"
          >
            Next
          </button>
        </div>
      ) : null}
    </section>
  );
}
