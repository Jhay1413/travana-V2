import type { TripRow } from "@shared/trip-explorer/trip-explorer.contract";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const UK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });

/** The Europe/London calendar day (yyyy-mm-dd) of an instant. */
export function ukDay(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "" : UK_DAY.format(date);
}

/** "7 Dec 26" from a yyyy-mm-dd day or an ISO timestamp (read as a UK day); "—" when empty. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const day = value.length > 10 ? ukDay(value) : value;
  const [year, month, date] = day.split("-");
  const m = Number(month);
  if (!year || !date || !(m >= 1 && m <= 12)) return "—";
  return `${Number(date)} ${MONTHS[m - 1]} ${year.slice(2)}`;
}

/** "Dec 2026" from yyyy-mm. */
export function formatMonth(month: string): string {
  const [year, m] = month.split("-");
  const idx = Number(m) - 1;
  return year && idx >= 0 && idx < 12 ? `${MONTHS[idx]} ${year}` : month;
}

/** "£3,960"; "-£120" below zero; "—" when there is no value. */
export function gbp(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return `${rounded < 0 ? "-" : ""}£${Math.abs(rounded).toLocaleString("en-GB")}`;
}

/** "£2.6k" from £1,000 up, whole pounds below; a negative keeps its sign in front ("-£1.5k"). */
export function gbpShort(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return abs >= 1000 ? `${sign}£${(abs / 1000).toFixed(1)}k` : `${sign}£${Math.round(abs)}`;
}

/** "2 adults, 2 children, 1 infant". */
export function guestsText(row: Pick<TripRow, "adults" | "children" | "infants">): string {
  const parts = [`${row.adults} adult${row.adults === 1 ? "" : "s"}`];
  if (row.children) parts.push(`${row.children} ${row.children === 1 ? "child" : "children"}`);
  if (row.infants) parts.push(`${row.infants} ${row.infants === 1 ? "infant" : "infants"}`);
  return parts.join(", ");
}

/** Profit as a whole-number percentage of price; null when either is missing or the price is zero. */
export function marginPercent(profit: number | null, price: number | null): number | null {
  if (profit === null || price === null || price <= 0) return null;
  return (profit / price) * 100;
}

export function marginText(profit: number | null, price: number | null): string {
  const pct = marginPercent(profit, price);
  return pct === null ? "—" : `${Math.round(pct)}%`;
}

/** "in 12 days" for a travel date 0..60 days away, otherwise "". */
export function dueText(travelDate: string | null, today: string): string {
  if (!travelDate) return "";
  const days = Math.round((Date.parse(`${travelDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(days) || days < 0 || days > 60) return "";
  return days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`;
}

export function nightsText(nights: number | null): string {
  return nights === null ? "—" : String(nights);
}

/** "<reference> · <title>" for a booking with a reference, else the title. */
export function rowTitle(row: Pick<TripRow, "title" | "reference">): string {
  return row.reference ? `${row.reference} · ${row.title}` : row.title;
}

export function countText(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
