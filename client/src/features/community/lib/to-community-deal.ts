import {
  COMMUNITY_CAPTION_MAX,
  COMMUNITY_HOOK_MAX,
  COMMUNITY_WHO_FOR_OPTIONS,
  holidayKindFromName,
  totalPerTraveller,
  type CommunityCardValue,
  type QuoteFormValues,
} from "@/features/quote";
import type { DealFinderDeal, DealFinderPostBody } from "../types";

/** Display names for the catalogue ids on the form. Anything unknown is null. */
export interface DealNames {
  country: string | null;
  destination: string | null;
  resort: string | null;
  /** Accommodation name. */
  accommodation: string | null;
  /** Lodge name (Hot Tub Break). */
  lodge: string | null;
  tourOperator: string | null;
  /** Outbound departure airport, already written "Name (CODE)". */
  departureAirport: string | null;
  boardBasis: string | null;
}

export const EMPTY_DEAL_NAMES: DealNames = {
  country: null,
  destination: null,
  resort: null,
  accommodation: null,
  lodge: null,
  tourOperator: null,
  departureAirport: null,
  boardBasis: null,
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** "Name (CODE)", or just the name when the airport has no code. */
export function airportLabel(name: string | null | undefined, code: string | null | undefined): string | null {
  const n = clean(name);
  if (!n) return null;
  const c = clean(code);
  return c ? `${n} (${c})` : n;
}

/** The deal link only when it is https (the server refuses anything else). */
export function httpsDealUrl(value: string | null | undefined): string | null {
  const link = clean(value);
  if (!link) return null;
  try {
    return new URL(link).protocol === "https:" ? link : null;
  } catch {
    return null;
  }
}

/** Total price divided by the travellers (adults + children), 2 d.p. Null when there is no price or nobody travelling. Same function as the form's "per person" line. */
export const pricePerPerson = totalPerTraveller;

/** The card title is capped at the server's 200 characters. */
export const MAX_TITLE_LENGTH = 200;

/** True when the form has a deal link that the card will NOT carry (anything but https). */
export function dealLinkDropped(quoteLink: string | null | undefined): boolean {
  return !!clean(quoteLink) && httpsDealUrl(quoteLink) === null;
}

const EXTRA_LISTS = ["transfers", "carHires", "attractionTickets", "loungePasses", "airportParkings", "extraAccommodations"] as const;

/**
 * Makes the saved form agree with what the deal finder can see: no discount, service charge or commission (hidden
 * fields an import may have filled), and no extras that are not part of the package. Extras kept in the package
 * carry no commission.
 */
export function sanitiseDealFinderValues(values: QuoteFormValues): QuoteFormValues {
  const next: Record<string, unknown> = { ...values, discount: 0, serviceCharge: 0, commission: 0 };
  for (const key of EXTRA_LISTS) {
    const list = values[key] as Array<{ isIncludedInPackage?: boolean; commission?: number }> | undefined;
    next[key] = (list ?? []).filter((extra) => extra.isIncludedInPackage !== false).map((extra) => ({ ...extra, commission: 0 }));
  }
  return next as unknown as QuoteFormValues;
}

/** The card's own title: what was typed, else "Hotel, Destination". */
export function dealTitle(quoteTitle: string | null | undefined, hotel: string | null, destination: string | null): string {
  return clean(quoteTitle) ?? ([hotel, destination].filter(Boolean).join(", ") || "");
}

/** The place on the card: the destination, with the resort after it when there is one. */
function dealDestination(names: DealNames): string | null {
  return [names.destination, names.resort].filter(Boolean).join(", ") || null;
}

/** The name on the card: the accommodation, the lodge for a Hot Tub Break, the ship for a cruise. */
export function dealHotelName(kind: ReturnType<typeof holidayKindFromName>, values: Pick<QuoteFormValues, "shipName">, names: DealNames): string | null {
  if (kind === "hot-tub") return clean(names.lodge);
  if (kind === "cruise") return clean(values.shipName);
  return clean(names.accommodation);
}

/**
 * The card columns for a deal, taken from the quote form. The price is per person (the form's total price
 * divided by the travellers), so priceBasis is always "pp" when there is a price.
 */
export function toCommunityDeal(
  values: QuoteFormValues,
  names: DealNames,
  packageTypeName: string | null | undefined,
  card: CommunityCardValue = EMPTY_COMMUNITY_CARD,
): DealFinderDeal {
  const kind = holidayKindFromName(packageTypeName);
  const hotelName = dealHotelName(kind, values, names);
  const place = dealDestination(names);
  const price = pricePerPerson(values.price, values.passengersAdults, values.passengersChildren);
  const nights = Number(values.nights);
  return {
    title: dealTitle(values.quoteTitle, hotelName, place).slice(0, MAX_TITLE_LENGTH),
    subtitle: null,
    destination: place,
    country: clean(names.country),
    hotelName,
    tourOperator: clean(names.tourOperator),
    departureAirport: clean(names.departureAirport),
    boardBasis: clean(names.boardBasis),
    // Flight Only has no nights.
    nights: kind !== "flight-only" && Number.isInteger(nights) && nights >= 1 ? nights : null,
    travelDate: ISO_DATE.test(values.travelDate ?? "") ? values.travelDate : null,
    price,
    priceBasis: price === null ? null : "pp",
    currency: "GBP",
    dealUrl: httpsDealUrl(values.quoteLink),
    hashtags: [],
    ...communityCardFields(card),
    holidayType: clean(packageTypeName),
  };
}

export const EMPTY_COMMUNITY_CARD: CommunityCardValue = { hook: "", caption: "", whoFor: "" };

/** The card's own fields from the form's "Community card" section: blank = null, text capped at the server's limits. */
export function communityCardFields(card: CommunityCardValue): Pick<DealFinderDeal, "hook" | "caption" | "whoFor"> {
  const whoFor = COMMUNITY_WHO_FOR_OPTIONS.find((o) => o === card.whoFor) ?? null;
  return {
    hook: clean(card.hook?.slice(0, COMMUNITY_HOOK_MAX)),
    caption: clean(card.caption?.slice(0, COMMUNITY_CAPTION_MAX)),
    whoFor,
  };
}

/** The section's values for a saved deal (Edit reopens with what was saved). */
export function toCommunityCardValue(deal: Partial<Pick<DealFinderDeal, "hook" | "caption" | "whoFor">> | null | undefined): CommunityCardValue {
  return { hook: deal?.hook ?? "", caption: deal?.caption ?? "", whoFor: deal?.whoFor ?? "" };
}

/** The whole request: the card columns, the ordered images and the form as filled in (so Edit can reopen it). */
export function toDealFinderPostBody(
  values: QuoteFormValues,
  names: DealNames,
  packageTypeName: string | null | undefined,
  images: string[],
  card: CommunityCardValue = EMPTY_COMMUNITY_CARD,
): DealFinderPostBody {
  return {
    deal: toCommunityDeal(values, names, packageTypeName, card),
    images,
    formValues: values as unknown as Record<string, unknown>,
  };
}
