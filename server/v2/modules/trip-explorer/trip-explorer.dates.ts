import type { TripFilters } from "@shared/trip-explorer/trip-explorer.contract";
import { ukDateString } from "../../utils/london-dates";
import type { TripDateBounds } from "./trip-explorer.types";

/** yyyy-mm-dd plus whole calendar days (immune to DST). */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}

/** Europe/London today as yyyy-mm-dd. */
export function londonToday(now: Date = new Date()): string {
  return ukDateString(now);
}

/** yyyy-mm of the London month `offset` months from the one containing `today`. */
export function addMonthsToMonthKey(monthKey: string, offset: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const index = (y ?? 0) * 12 + ((m ?? 1) - 1) + offset;
  const year = Math.floor(index / 12);
  return `${year}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/**
 * Resolves the travel and created windows to inclusive London days. "last N days" and "next N days" are N London
 * days including today (last7 = today and the 6 days before). "nextYear" is the next calendar year (the design's "In 2027"); "past" is every day before today.
 */
export function resolveBounds(filters: Pick<TripFilters, "travel" | "created">, now: Date = new Date()): TripDateBounds {
  const today = londonToday(now);
  const year = Number(today.slice(0, 4));
  const bounds: TripDateBounds = { travelFrom: null, travelTo: null, createdFrom: null, createdTo: null };

  switch (filters.travel) {
    case "next30": bounds.travelFrom = today; bounds.travelTo = addDaysToIsoDate(today, 29); break;
    case "next90": bounds.travelFrom = today; bounds.travelTo = addDaysToIsoDate(today, 89); break;
    case "nextYear": bounds.travelFrom = `${year + 1}-01-01`; bounds.travelTo = `${year + 1}-12-31`; break;
    case "past": bounds.travelTo = addDaysToIsoDate(today, -1); break;
    case "any": break;
  }

  switch (filters.created) {
    case "today": bounds.createdFrom = today; bounds.createdTo = today; break;
    case "last7": bounds.createdFrom = addDaysToIsoDate(today, -6); bounds.createdTo = today; break;
    case "thisMonth": bounds.createdFrom = `${today.slice(0, 7)}-01`; bounds.createdTo = today; break;
    case "last90": bounds.createdFrom = addDaysToIsoDate(today, -89); bounds.createdTo = today; break;
    case "any": break;
  }

  return bounds;
}

/** The calendar's 12 months, starting with the current London month. */
export function calendarMonths(count: number, now: Date = new Date()): string[] {
  const first = londonToday(now).slice(0, 7);
  return Array.from({ length: count }, (_, i) => addMonthsToMonthKey(first, i));
}
