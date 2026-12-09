/**
 * Pure builders for the Hotel Only and Flight Only variants of the holiday page:
 * hero copy, summary strip, trip subtitle, the "nothing here yet" notice and the
 * compare "Check-in" cell. Package, hot tub and cruise types never reach these
 * (heroVariant / variantSubtitle return null for them).
 */
import type { QuoteDisplay } from "@/features/quote/components/quote-types";
import { formatTime24 } from "@/features/quote/components/quote-types";
import { hasAnyFlight, hasInboundFlight, legHasData } from "@/features/client/lib/flight-legs";
import { holidayKind, type HolidayKind } from "@/features/client/lib/holiday-kind";
import { addDaysIso, dateWithTime, formatLongDate, isoDatePart } from "@/features/client/lib/stay-dates";

interface StarSource {
  accommodations?: ReadonlyArray<{ is_primary?: boolean | null; star_rating?: number | null }> | null;
}

/** Star rating (whole number 1 to 5) of the primary hotel; null when it is not set. Falls back to the first hotel, like the rest of the page. */
export function starRatingOf(raw: StarSource): number | null {
  const list = raw.accommodations ?? [];
  const hotel = list.find((a) => a.is_primary) ?? list[0];
  const n = hotel?.star_rating;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

export function nightsText(n: number): string {
  return `${n} night${n === 1 ? "" : "s"}`;
}

/** Check-in date (YYYY-MM-DD) of the primary hotel, falling back to the travel date; "" when neither is set. */
export function checkInIso(q: Pick<QuoteDisplay, "checkInDate" | "travelDate">): string {
  return isoDatePart(q.checkInDate || q.travelDate);
}

/** There is no stored check-out: it is the check-in date plus the number of nights. Null when either is missing. */
export function checkOutIso(q: Pick<QuoteDisplay, "checkInDate" | "travelDate" | "nights">): string | null {
  const checkIn = checkInIso(q);
  if (!checkIn || !(q.nights > 0)) return null;
  return addDaysIso(checkIn, q.nights);
}

/** "Resort, Destination, Country" from the names that exist; neighbours with the same name are shown once. */
export function hotelLocation(q: Pick<QuoteDisplay, "resortName" | "destinationName" | "countryName">): string {
  const parts: string[] = [];
  for (const name of [q.resortName, q.destinationName, q.countryName]) {
    if (name && name.trim().toLowerCase() !== (parts[parts.length - 1] ?? "").toLowerCase()) parts.push(name.trim());
  }
  return parts.join(", ");
}

export interface HeroVariant {
  badge: { label: string; icon: "bed" | "plane" };
  title: string;
  place: string;
  stars: number | null;
  /** Summary strip under the photos, one entry per item. */
  strip: string[];
  /** Chips row; only the star chip for hotels, none for flights. */
  chips: string[];
  /** Appended to the per-person line, e.g. " · hotel only". */
  priceSuffix: string;
}

function hotelVariant(q: QuoteDisplay, stars: number | null, pax: string | null, fallbackTitle: string): HeroVariant {
  const time = formatTime24(q.checkInTime);
  const checkIn = dateWithTime(checkInIso(q), time, ", ");
  const checkOut = formatLongDate(checkOutIso(q));
  const stay = [q.nights > 0 ? nightsText(q.nights) : "", q.accommodation.board].filter(Boolean).join(", ");
  return {
    badge: { label: "Hotel only", icon: "bed" },
    title: q.accommodation.property || fallbackTitle,
    place: hotelLocation(q),
    stars,
    strip: [checkIn && `Check in ${checkIn}`, checkOut && `Check out ${checkOut}`, stay, pax ?? ""].filter(Boolean),
    chips: stars ? [`${stars} star`] : [],
    priceSuffix: " · hotel only",
  };
}

/**
 * Where a Flight Only trip goes. A Flight Only record has no hotel of its own, so the destination and country
 * come from a hotel row when one exists (a legacy primary hotel); otherwise it is the outbound arrival airport's
 * name, with no country. Empty strings when nothing is known.
 */
export function flightOnlyPlace(q: Pick<QuoteDisplay, "destinationName" | "destination" | "countryName" | "flights">): { destination: string; country: string } {
  const destination = (q.destinationName || q.destination || "").trim();
  const country = (q.countryName || "").trim();
  if (destination || country) return { destination, country };
  return { destination: (q.flights.outbound.to || "").trim(), country: "" };
}

function flightVariant(q: QuoteDisplay, pax: string | null, fallbackTitle: string): HeroVariant {
  const out = q.flights.outbound;
  const back = q.flights.inbound;
  const hasOut = legHasData(out);
  const outbound = dateWithTime(out.departDate, formatTime24(out.departTime), ", ");
  const ret = dateWithTime(back.departDate, formatTime24(back.departTime), ", ");
  const returnPart = hasInboundFlight(q) ? (ret ? `Return ${ret}` : "Return") : hasOut ? "One way" : "";
  return {
    badge: { label: "Flight only", icon: "plane" },
    title: out.from && out.to ? `${out.from} to ${out.to}` : fallbackTitle,
    place: [flightOnlyPlace(q).destination, flightOnlyPlace(q).country].filter(Boolean).join(", "),
    stars: null,
    strip: [outbound && `Outbound ${outbound}`, returnPart, pax ?? ""].filter(Boolean),
    chips: [],
    priceSuffix: " · flight only",
  };
}

/** Hero copy for Hotel Only / Flight Only; null for every other type (the hero then renders as before). */
export function heroVariant(q: QuoteDisplay, stars: number | null, pax: string | null, fallbackTitle: string): HeroVariant | null {
  const kind = holidayKind(q.packageType);
  if (kind === "hotel-only") return hotelVariant(q, stars, pax, fallbackTitle);
  if (kind === "flight-only") return flightVariant(q, pax, fallbackTitle);
  return null;
}

/** First tab of the trip card. */
export function tripTabLabel(kind: HolidayKind): string {
  if (kind === "hotel-only") return "The stay";
  if (kind === "flight-only") return "The journey";
  return "The Trip";
}

/** "Start to finish · ..." line for Hotel Only / Flight Only; null for other types. */
export function variantSubtitle(q: QuoteDisplay, kind: HolidayKind): string | null {
  if (kind === "hotel-only") {
    const checkIn = checkInIso(q);
    const checkOut = checkOutIso(q);
    const range = checkIn && checkOut ? `${formatLongDate(checkIn, false)} to ${formatLongDate(checkOut)}` : formatLongDate(checkIn);
    return ["Start to finish", range, q.nights > 0 ? nightsText(q.nights) : ""].filter(Boolean).join(" · ");
  }
  if (kind === "flight-only") {
    const out = formatLongDate(q.flights.outbound.departDate);
    const back = hasInboundFlight(q) ? formatLongDate(q.flights.inbound.departDate) : "";
    return ["Start to finish", out && back ? `${out} to ${back}` : out].filter(Boolean).join(" · ");
  }
  return null;
}

export type NoticeButtonKey = "add-flights" | "add-transfer" | "add-hotel";

export interface TripNotice {
  text: string;
  /** Empty when the page is read-only. */
  buttons: Array<{ key: NoticeButtonKey; label: string }>;
}

const NOTICE_BUTTONS: Record<NoticeButtonKey, string> = {
  "add-flights": "Add flights",
  "add-transfer": "Add transfer",
  "add-hotel": "Add hotel",
};

/**
 * The dashed box under the stops. Hotel Only: flights and transfers are extras, so it says which are missing.
 * Flight Only: it says when there is no hotel. `canEdit` false (read-only) keeps the text but drops the buttons.
 */
export function tripNotice(q: QuoteDisplay, kind: HolidayKind, canEdit: boolean, noun: "quote" | "booking" = "quote"): TripNotice | null {
  const make = (text: string, keys: NoticeButtonKey[]): TripNotice => ({
    text,
    buttons: canEdit ? keys.map((key) => ({ key, label: NOTICE_BUTTONS[key] })) : [],
  });
  if (kind === "hotel-only") {
    const flights = hasAnyFlight(q);
    const transfer = q.transfers.length > 0;
    if (transfer) return flights ? null : make(`No flights in this ${noun}.`, ["add-flights"]);
    return flights ? make(`No transfers in this ${noun}.`, ["add-transfer"]) : make(`No flights or transfers in this ${noun}.`, ["add-flights", "add-transfer"]);
  }
  if (kind === "flight-only") {
    const hotel = Boolean(q.accommodation.property) || q.extraAccommodations.some((a) => a.property || a.checkInDate);
    return hotel ? null : make(`No hotel in this ${noun}.`, ["add-hotel"]);
  }
  return null;
}

/** Compare table "Check-in" cell: "Mon 21 Dec, from 15:00", or "Not set" without a primary hotel check-in. */
export function compareCheckIn(q: Pick<QuoteDisplay, "checkInDate" | "checkInTime">): string {
  const time = formatTime24(q.checkInTime);
  return dateWithTime(q.checkInDate, time, ", from ", false) || "Not set";
}
