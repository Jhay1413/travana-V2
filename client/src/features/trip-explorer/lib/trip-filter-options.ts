import {
  TRIP_SOURCES,
  TRIP_SOURCE_LABELS,
  type TripCreatedWindow,
  type TripFilters,
  type TripGuestBand,
  type TripSource,
  type TripTravelWindow,
} from "@shared/trip-explorer/trip-explorer.contract";
import { selectedStatusChips } from "./trip-status";

export interface Option<T extends string> {
  value: T;
  label: string;
}

/** "In 2027" is the next calendar year, so the label is built from the current UK year. */
export function travelOptions(currentYear: number): Array<Option<TripTravelWindow>> {
  return [
    { value: "any", label: "Any" },
    { value: "next30", label: "Next 30 days" },
    { value: "next90", label: "Next 3 months" },
    { value: "nextYear", label: `In ${currentYear + 1}` },
    { value: "past", label: "Already travelled" },
  ];
}

export const CREATED_OPTIONS: Array<Option<TripCreatedWindow>> = [
  { value: "any", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "last7", label: "Last 7 days" },
  { value: "thisMonth", label: "This month" },
  { value: "last90", label: "Last 3 months" },
];

export const GUEST_OPTIONS: Array<Option<TripGuestBand>> = [
  { value: "any", label: "Any" },
  { value: "1-2", label: "1 to 2" },
  { value: "3-4", label: "3 to 4" },
  { value: "5+", label: "5 or more" },
];

export const SOURCE_OPTIONS: Array<Option<TripSource>> = TRIP_SOURCES.map((value) => ({ value, label: TRIP_SOURCE_LABELS[value] }));

/** The number on the Filters button: one per chip switched on, one per non-default window, one per price bound. */
export function activeFilterCount(f: TripFilters): number {
  return (
    selectedStatusChips(f.kind, f.statuses) +
    f.agentIds.length +
    f.destinations.length +
    f.sources.length +
    (f.travel !== "any" ? 1 : 0) +
    (f.created !== "any" ? 1 : 0) +
    (f.guests !== "any" ? 1 : 0) +
    (f.priceMin !== null ? 1 : 0) +
    (f.priceMax !== null ? 1 : 0)
  );
}

export function toggleIn<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export const PRICE_RANGE_ERROR = "From must not be more than To.";

/** The message for a price range that cannot match anything (From above To); null when it is fine or open-ended. */
export function priceRangeError(min: number | null, max: number | null): string | null {
  return min !== null && max !== null && min > max ? PRICE_RANGE_ERROR : null;
}

/** A whole-pound price from a text box: digits only, empty = no bound. */
export function parsePriceInput(text: string): number | null {
  const digits = text.replace(/\D/g, "");
  return digits === "" ? null : Number(digits);
}
