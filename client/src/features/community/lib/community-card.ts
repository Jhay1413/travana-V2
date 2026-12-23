import type { CommunityPost } from "../types";

export interface CommunityCardField {
  label: string;
  value: string;
}

const DASH = "—";

const CURRENCY_SYMBOLS: Record<string, string> = { GBP: "£", EUR: "€", USD: "$" };

function text(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === "" ? DASH : String(value);
}

/** "2026-03-14" -> "14/03/2026"; anything else -> "—". Read as a calendar day, so no timezone shift. */
export function formatTravelDate(value: string | null | undefined): string {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : DASH;
}

/** "£1,299pp" or "£2,598 total"; "—" when there is no usable price. A currency other than GBP/EUR/USD is written as its code. */
export function communityPriceLabel(post: Pick<CommunityPost, "price" | "priceBasis" | "currency">): string {
  const amount = parseFloat(post.price ?? "");
  if (Number.isNaN(amount)) return DASH;
  const currency = (post.currency || "GBP").toUpperCase();
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const formatted = amount.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return post.priceBasis === "total" ? `${symbol}${formatted} total` : `${symbol}${formatted}pp`;
}

/** Second line under the title: the source subtitle, else "Country, Destination", else the hotel. */
export function communitySubtitle(post: Pick<CommunityPost, "subtitle" | "country" | "destination" | "hotelName">): string {
  if (post.subtitle?.trim()) return post.subtitle.trim();
  const place = [post.country, post.destination].filter(Boolean).join(", ");
  return place || post.hotelName || "";
}

/** The deal link only when it is a plain http(s) URL (scraped data is never trusted as a link target), else null. */
export function safeDealUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** First image of the deal, or null (the card then shows the default hotel picture). */
export function communityCover(post: Pick<CommunityPost, "images">): string | null {
  return post.images.find((image) => !!image.url)?.url ?? null;
}

/** The four key-value cells on a card, in the same order as a Social Posts quote card. */
export function communityCardFields(post: Pick<CommunityPost, "departureAirport" | "nights" | "boardBasis" | "travelDate">): CommunityCardField[] {
  return [
    { label: "Departing", value: text(post.departureAirport) },
    { label: "Nights", value: text(post.nights) },
    { label: "Board", value: text(post.boardBasis) },
    { label: "Travel date", value: formatTravelDate(post.travelDate) },
  ];
}

/**
 * Makes a URL safe inside a double-quoted CSS url("..."). Existing percent escapes are left alone
 * (the image proxy URL is already encoded, so encodeURI would turn %2F into %252F).
 */
export function cssUrl(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/"/g, "%22")
    .replace(/\\/g, "%5C")
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/'/g, "%27");
}
