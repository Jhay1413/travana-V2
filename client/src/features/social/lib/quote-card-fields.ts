import type { EnrichedQuote } from "@/features/quote/types";
import { buildGenerateParams, getBoardBasis, getDepartingAirport } from "@shared/social/quote-card-fields";

export function formatDate(d: string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "—";
  const datePart = date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  const timePart = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  return `${datePart} ${timePart}`;
}

export function formatPrice(price: string | null | undefined): string {
  if (!price) return "—";
  const num = parseFloat(price);
  if (isNaN(num)) return "—";
  return `£${num.toFixed(2)}`;
}

export function getSubtitle(q: EnrichedQuote): string {
  const parts: string[] = [];
  if (q.country_name) parts.push(q.country_name);
  if (q.destination_name) parts.push(q.destination_name);
  if (!parts.length && q.park_name) parts.push(q.park_name);
  if (!parts.length && q.park_location) parts.push(q.park_location);
  return parts.join(" · ") || "—";
}

export function getHotelName(q: EnrichedQuote): string {
  if (q.accommodations && q.accommodations.length > 0) return q.accommodations[0].accomodation_name || "—";
  if (q.lodge_name) return q.lodge_name;
  if (q.park_name) return q.park_name;
  return "—";
}

export function getFirstImage(q: EnrichedQuote): string | null {
  if (q.images && q.images.length > 0) {
    const primary = q.images.find((img) => img.isPrimary);
    return (primary || q.images[0]).image_url || null;
  }
  return null;
}

export function getCruise(q: EnrichedQuote) {
  return q.cruises && q.cruises.length > 0 ? q.cruises[0] : undefined;
}

export function isCruiseQuote(q: EnrichedQuote): boolean {
  return (q.cruises?.length ?? 0) > 0
    || (q.quote_type || "").toLowerCase().includes("cruise")
    || (q.holiday_type_name || "").toLowerCase().includes("cruise");
}

export function isLodgeQuote(q: EnrichedQuote): boolean {
  return q.quote_type === "hot_tub_break"
    || !!q.lodge_id
    || !!q.park_id
    || (q.quote_type || "").toLowerCase().includes("lodge")
    || (q.holiday_type_name || "").toLowerCase().includes("lodge");
}

export function getGuests(q: EnrichedQuote): number {
  return (q.adult ?? 0) + (q.child ?? 0);
}

/** "£1,379.00pp", or "—" when the quote has no per-person price. */
export function pricePerPersonLabel(q: EnrichedQuote): string {
  const num = parseFloat(q.price_per_person ?? "");
  if (isNaN(num)) return "—";
  return `£${num.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}pp`;
}

// The generate-params builder and the two airport/board helpers it needs live in shared/ so the server
// builds identical params; they are re-exported here to keep the existing client import path.
export { buildGenerateParams, getBoardBasis, getDepartingAirport };
