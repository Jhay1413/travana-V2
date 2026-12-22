import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEVEL_NAMES, PLACE_LEVELS, missingDetails, plural, starsText } from "../lib/travel-data";
import type {
  PlaceSelection,
  TravelCountryRow,
  TravelDestinationNode,
  TravelHotelRow,
  TravelPage,
  TravelPlaceLevel,
  TravelResortRow,
} from "../types";
import { CARD_CLASS } from "./travel-ui";

interface ColumnItem {
  id: string;
  name: string;
  sub: string;
  active: boolean;
  gaps: number;
  chevron: boolean;
}

function byName<T extends { name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name));
}

function countryItems(rows: readonly TravelCountryRow[]): ColumnItem[] {
  return byName(rows).map((c) => ({
    id: c.id,
    name: c.name,
    sub: `${plural(c.destinationCount, "destination")} · ${plural(c.hotelCount, "hotel")}`,
    active: c.isActive,
    gaps: c.hotelsMissingDetails,
    chevron: true,
  }));
}

function destinationItems(rows: readonly TravelDestinationNode[]): ColumnItem[] {
  return byName(rows).map((d) => ({ id: d.id, name: d.name, sub: plural(d.resortCount, "resort"), active: d.isActive, gaps: d.hotelsMissingDetails, chevron: true }));
}

function resortItems(rows: readonly TravelResortRow[]): ColumnItem[] {
  return byName(rows).map((r) => ({ id: r.id, name: r.name, sub: plural(r.hotelCount, "hotel"), active: r.isActive, gaps: r.hotelsMissingDetails, chevron: true }));
}

function hotelItems(rows: readonly TravelHotelRow[]): ColumnItem[] {
  return byName(rows).map((h) => {
    const quotes = h.usage.quotes;
    const stars = h.starRating ? starsText(h.starRating) : "No star rating";
    return {
      id: h.id,
      name: h.name,
      sub: `${stars} · ${quotes} ${quotes === 1 ? "quote" : "quotes"}`,
      active: h.isActive,
      gaps: missingDetails(h).length,
      chevron: false,
    };
  });
}

export interface PlaceColumnsProps {
  canEdit: boolean;
  countries: readonly TravelCountryRow[];
  destinations: readonly TravelDestinationNode[];
  resorts: readonly TravelResortRow[];
  hotels: TravelPage<TravelHotelRow> | undefined;
  hotelsLoading: boolean;
  hotelPage: number;
  /** A hotel name the column is narrowed to (after jumping to one from a search). */
  hotelHint: string;
  selection: PlaceSelection;
  /** The column the editor is showing; none while adding. */
  focus: TravelPlaceLevel | null;
  names: Record<"country" | "destination" | "resort", string | null>;
  onPick: (level: TravelPlaceLevel, id: string) => void;
  onAdd: (level: TravelPlaceLevel) => void;
  onHotelPage: (page: number) => void;
  onClearHint: () => void;
}

export function PlaceColumns(props: PlaceColumnsProps) {
  const { canEdit, selection } = props;
  const lists: Record<TravelPlaceLevel, ColumnItem[]> = {
    country: countryItems(props.countries),
    destination: selection.country ? destinationItems(props.destinations) : [],
    resort: selection.destination ? resortItems(props.resorts) : [],
    hotel: selection.resort ? hotelItems(props.hotels?.rows ?? []) : [],
  };

  return (
    <div className="grid min-w-0 flex-[2.4_1_760px] grid-cols-4 gap-3" data-testid="travel-places-columns">
      {PLACE_LEVELS.map((level, i) => {
        const parent = i > 0 ? PLACE_LEVELS[i - 1] : null;
        const parentId = parent ? selection[parent] : null;
        const items = lists[level];
        const parentName = parent && parent !== "hotel" ? props.names[parent as "country" | "destination" | "resort"] : null;
        const canAdd = canEdit && (i === 0 || !!parentId);
        const total = level === "hotel" && props.hotels ? props.hotels.total : items.length;
        const showCount = i === 0 || !!parentId;
        const pageCount = props.hotels ? Math.max(1, Math.ceil(props.hotels.total / props.hotels.pageSize)) : 1;
        return (
          <section
            key={level}
            aria-label={LEVEL_NAMES[level].many}
            className={cn(CARD_CLASS, "flex min-h-[440px] flex-col gap-1 p-3")}
            data-testid={`travel-column-${level}`}
          >
            <div className="flex items-center justify-between px-1 pb-2 pt-0.5">
              <span>
                <b className="text-sm font-semibold">{LEVEL_NAMES[level].many}</b>{" "}
                <span className="text-xs text-[#4B5563]" data-testid={`travel-column-count-${level}`}>{showCount ? String(total) : ""}</span>
                <span className="block text-[11px] text-[#4B5563]">{parentId && parentName ? `in ${parentName}` : ""}</span>
              </span>
              {canAdd ? (
                <button
                  type="button"
                  onClick={() => props.onAdd(level)}
                  aria-label={`Add a ${LEVEL_NAMES[level].one.toLowerCase()}`}
                  data-testid={`button-add-${level}`}
                  className="h-9 w-9 cursor-pointer rounded-[10px] border border-dashed border-[#F59E0B] bg-[#FFFBEB] text-lg font-bold text-[#B45309]"
                >
                  +
                </button>
              ) : null}
            </div>

            {level === "hotel" && props.hotelHint ? (
              <button
                type="button"
                onClick={props.onClearHint}
                className="mx-1 mb-1 cursor-pointer rounded-lg bg-[#FFFBEB] px-2 py-1 text-left text-[11px] text-[#92400E]"
                data-testid="button-clear-hotel-hint"
              >
                Showing “{props.hotelHint}” only. Show all hotels
              </button>
            ) : null}

            {items.map((item) => {
              const on = selection[level] === item.id;
              const focused = on && props.focus === level;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => props.onPick(level, item.id)}
                  data-testid={`row-${level}-${item.id}`}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-[9px] text-left text-[#1F2937]",
                    focused ? "border-2 border-[#F59E0B]" : "border border-transparent",
                    on ? "bg-[#FFFBEB]" : "bg-transparent",
                    item.active ? "" : "opacity-60",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-semibold">{item.name}</span>
                    <span className={cn("text-[11px]", item.active ? "text-[#4B5563]" : "text-[#9CA3AF]")}>
                      {item.active ? item.sub : `Hidden · ${item.sub}`}
                    </span>
                  </span>
                  {item.gaps > 0 ? (
                    <span
                      className="grid h-5 min-w-5 place-items-center rounded-full bg-[#FEF3C7] px-1.5 text-[11px] font-bold text-[#92400E]"
                      data-testid={`flag-gaps-${item.id}`}
                    >
                      {item.gaps}
                    </span>
                  ) : null}
                  {item.chevron ? <ChevronRight aria-hidden className="h-3.5 w-3.5 flex-none text-[#9CA3AF]" strokeWidth={2.4} /> : null}
                </button>
              );
            })}

            {items.length === 0 ? (
              <p className="mx-1.5 my-2 text-xs leading-normal text-[#4B5563]" data-testid={`travel-column-empty-${level}`}>
                {level === "hotel" && props.hotelsLoading && selection.resort
                  ? "Loading…"
                  : parent && !parentId
                    ? `Pick a ${LEVEL_NAMES[parent].one.toLowerCase()} first.`
                    : canEdit
                      ? "None yet. Use + to add one."
                      : "None yet."}
              </p>
            ) : null}

            {level === "hotel" && pageCount > 1 ? (
              <div className="mt-auto flex items-center justify-between px-1 pt-2 text-[11px] text-[#4B5563]">
                <button
                  type="button"
                  disabled={props.hotelPage <= 1}
                  onClick={() => props.onHotelPage(props.hotelPage - 1)}
                  className="cursor-pointer rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 font-semibold disabled:opacity-40"
                  data-testid="button-hotels-prev"
                >
                  Previous
                </button>
                <span>
                  {props.hotelPage} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={props.hotelPage >= pageCount}
                  onClick={() => props.onHotelPage(props.hotelPage + 1)}
                  className="cursor-pointer rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 font-semibold disabled:opacity-40"
                  data-testid="button-hotels-next"
                >
                  Next
                </button>
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
