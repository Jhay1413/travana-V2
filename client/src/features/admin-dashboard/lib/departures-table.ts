import { dateTileParts, formatTravelDate, type DepartureRow } from "@/features/departures";
import { dealTypeHref } from "@/lib/deal-links";
import { plural } from "./money";

/** The card shows the departures closest to travel; the full list page has the rest. */
export const DEPARTURE_ROW_CAP = 6;

export type OutstandingItem = "paid" | "passports" | "tickets";

export const ACTION_LABELS: Record<OutstandingItem, string> = {
  paid: "Chase balance",
  passports: "Request passport",
  tickets: "Chase operator",
};

export const OUTSTANDING_PILL: Record<OutstandingItem, string> = {
  paid: "Not paid",
  passports: "Missing",
  tickets: "Not in",
};

export interface DepartureTableRow {
  bookingId: string;
  /** "Sat" */
  day: string;
  /** "12 Dec" */
  date: string;
  who: string;
  /** "Lapland · 3 nights · 4 travellers" with missing parts skipped. */
  trip: string;
  paid: boolean;
  tickets: boolean;
  passports: boolean;
  /** The first outstanding item (paid, then passports, then tickets); null when all are done. */
  firstOutstanding: OutstandingItem | null;
  actionLabel: string | null;
  /** The client's holiday page for this booking. */
  href: string;
}

export function tripText(row: Pick<DepartureRow, "destination" | "nights" | "travellers">): string {
  const parts: string[] = [];
  if (row.destination) parts.push(row.destination);
  if (row.nights !== null && row.nights > 0) parts.push(plural(row.nights, "night"));
  if (row.travellers > 0) parts.push(plural(row.travellers, "traveller"));
  return parts.join(" · ");
}

export function firstOutstanding(c: Pick<DepartureRow["checks"], "fullyPaid" | "passportInfo" | "ticketsInHouse">): OutstandingItem | null {
  if (!c.fullyPaid) return "paid";
  if (!c.passportInfo) return "passports";
  if (!c.ticketsInHouse) return "tickets";
  return null;
}

export function mapDepartureRow(row: DepartureRow): DepartureTableRow {
  const first = firstOutstanding(row.checks);
  return {
    bookingId: row.bookingId,
    day: dateTileParts(row.travelDate).day,
    date: formatTravelDate(row.travelDate).slice(4),
    who: row.clientName,
    trip: tripText(row),
    paid: row.checks.fullyPaid,
    tickets: row.checks.ticketsInHouse,
    passports: row.checks.passportInfo,
    firstOutstanding: first,
    actionLabel: first ? ACTION_LABELS[first] : null,
    href: dealTypeHref("booking", row.bookingId, row.clientId),
  };
}

/** Departures with at least one of the three checks outstanding. */
export function needSomethingCount(rows: DepartureRow[]): number {
  return rows.filter((r) => firstOutstanding(r.checks) !== null).length;
}

export function departuresSubtitle(rows: DepartureRow[]): string {
  const k = needSomethingCount(rows);
  return `Closest to departure · ${plural(rows.length, "trip")} · ${k} ${k === 1 ? "needs" : "need"} something`;
}

export interface DepartureTableModel {
  subtitle: string;
  rows: DepartureTableRow[];
}

export function buildDepartureTable(rows: DepartureRow[], cap = DEPARTURE_ROW_CAP): DepartureTableModel {
  // Stable sort: rows with the same travel date keep the server's order (client name, then id).
  const nearest = [...rows].sort((a, b) => a.travelDate.localeCompare(b.travelDate)).slice(0, cap);
  return { subtitle: departuresSubtitle(nearest), rows: nearest.map(mapDepartureRow) };
}
