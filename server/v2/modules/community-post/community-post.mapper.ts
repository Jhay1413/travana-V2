import { COMMUNITY_REGION_LABELS, communityRegionOf } from "@shared/community/community-region";
import type { CommunityPostCardRow, CommunityPostDerivedRow, CommunityPostItem } from "./community-post.types";

/** The item fields every community card has, whoever asks (staff feed, Deal finder feed, Super Admin list). */
export type CommunityCardFields = Omit<CommunityPostItem, "addedPostId" | "addedQuoteId">;

/** A stored price basis other than pp / total reads as unknown. */
export function priceBasisOf(value: string | null): "pp" | "total" | null {
  return value === "pp" || value === "total" ? value : null;
}

/** Card row (+ the figures the query derived) -> the wire fields shared by every feed. */
export function communityCardFields(row: CommunityPostCardRow & CommunityPostDerivedRow): CommunityCardFields {
  const region = communityRegionOf(row.region);
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    destination: row.destination,
    country: row.country,
    hotelName: row.hotel_name,
    tourOperator: row.tour_operator,
    departureAirport: row.departure_airport,
    boardBasis: row.board_basis,
    nights: row.nights,
    travelDate: row.travel_date,
    price: row.price,
    priceBasis: priceBasisOf(row.price_basis),
    currency: row.currency,
    dealUrl: row.deal_url,
    images: row.images.map((image) => ({ url: image.url })),
    createdAt: row.created_at.toISOString(),
    region,
    regionLabel: COMMUNITY_REGION_LABELS[region],
    hook: row.hook,
    caption: row.caption,
    whoFor: row.who_for,
    posterName: row.poster_name,
    pricePerPerson: row.price_per_person,
    isNew: row.is_new,
  };
}
