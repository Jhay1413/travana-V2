import type { FieldIconKey, TripStopData } from "@/features/client";
import type { CommunityCruiseDetail, CommunityFlightLegDetail, CommunityLodgeDetail, CommunityPost, CommunityPostDetails } from "../types";
import { gbpWhole, shortTravelDate } from "./community-feed-view";

/** One icon + label + value cell of the popup's grids (same look as the quote page's "Holiday details"). */
export interface DetailFact {
  /** Test id suffix: text-details-<key>. */
  key: string;
  icon: FieldIconKey;
  label: string;
  value: string;
}

export interface DetailsView {
  /** The hotel, place, dates, travellers and operator rows that have a value. */
  facts: DetailFact[];
  /** Null when the deal has no flight legs. */
  flights: { outbound: TripStopData[]; inbound: TripStopData[] } | null;
  cruise: { facts: DetailFact[]; itinerary: { day: number; text: string }[] } | null;
  lodge: { facts: DetailFact[] } | null;
  /** Null when there is no usable price. */
  price: { perPerson: string | null; total: string | null } | null;
}

type CardPost = Pick<CommunityPost, "price" | "priceBasis" | "pricePerPerson" | "departureAirport" | "boardBasis" | "nights" | "travelDate">;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function fact(key: string, icon: FieldIconKey, label: string, value: string | null | undefined): DetailFact[] {
  const text = value?.trim();
  return text ? [{ key, icon, label, value: text }] : [];
}

/** "Alcudia, Majorca" without repeating a name. */
function place(parts: (string | null)[]): string {
  const seen: string[] = [];
  for (const part of parts) if (part && !seen.includes(part)) seen.push(part);
  return seen.join(", ");
}

export function travellersText(t: { adults: number; children: number; infants: number }): string {
  const children = t.children === 1 ? "1 child" : `${t.children} children`;
  return [t.adults > 0 ? plural(t.adults, "adult") : "", t.children > 0 ? children : "", t.infants > 0 ? plural(t.infants, "infant") : ""].filter(Boolean).join(", ");
}

function airportText(airport: { code: string; name: string } | null): string {
  if (!airport) return "Airport TBC";
  return airport.code && airport.name ? `${airport.code} · ${airport.name}` : airport.code || airport.name;
}

function legStop(leg: CommunityFlightLegDetail, direction: "out" | "back", index: number): TripStopData {
  const date = shortTravelDate(leg.departDate);
  const lines = [date ? (leg.departTime ? `${date} · ${leg.departTime}` : date) : "", leg.flightNumber ? `Flight ${leg.flightNumber}` : ""].filter(Boolean);
  const label = index > 0 ? (direction === "out" ? "Outbound connection" : "Return connection") : direction === "out" ? "Outbound flight" : "Return flight";
  return {
    id: `${direction}-${index}`,
    kind: direction === "out" ? "outbound-flight" : "return-flight",
    tone: direction === "out" ? "out" : "return",
    icon: direction === "out" ? "plane" : "plane-return",
    label,
    title: "",
    lines,
    pills: [],
    from: airportText(leg.from),
    to: airportText(leg.to),
    departTime: leg.departTime ?? undefined,
    arriveTime: leg.arriveTime ?? undefined,
    landsNextDay: !!leg.departDate && !!leg.arriveDate && leg.arriveDate > leg.departDate,
    sortKey: `${direction === "out" ? "1" : "2"}-${index}`,
  };
}

function cruiseView(cruise: CommunityCruiseDetail): NonNullable<DetailsView["cruise"]> {
  return {
    facts: [
      ...fact("cruise-title", "anchor", "Cruise", cruise.title),
      ...fact("cruise-line", "ship", "Cruise line", cruise.line),
      ...fact("cruise-ship", "ship", "Ship", cruise.ship),
      ...fact("cruise-date", "calendar-days", "Sailing date", shortTravelDate(cruise.sailingDate)),
      ...fact("cruise-cabin", "bed-double", "Cabin type", cruise.cabinType),
      ...fact("cruise-embark", "map-pin", "Embarkation", cruise.embarkation),
      ...fact("cruise-debark", "log-out", "Debarkation", cruise.debarkation),
      ...fact("cruise-extras", "package-plus", "Extras", cruise.extras),
      ...fact("cruise-pre", "moon-star", "Stay before", cruise.preStayNights > 0 ? plural(cruise.preStayNights, "night") : null),
      ...fact("cruise-post", "moon-star", "Stay after", cruise.postStayNights > 0 ? plural(cruise.postStayNights, "night") : null),
      ...fact("cruise-only", "anchor", "Cruise only", cruise.cruiseOnly ? "Yes, no flights" : null),
    ],
    itinerary: cruise.itinerary.map((d) => ({ day: d.day, text: d.subDescription ? `${d.description} · ${d.subDescription}` : d.description })),
  };
}

function lodgeView(lodge: CommunityLodgeDetail): NonNullable<DetailsView["lodge"]> {
  return {
    facts: [
      ...fact("lodge-park", "map-pin", "Park", lodge.parkName),
      ...fact("lodge-location", "globe", "Location", lodge.parkLocation),
      ...fact("lodge-name", "hotel", "Lodge", lodge.lodgeName),
      ...fact("lodge-sleeps", "users", "Sleeps", lodge.sleeps ? String(lodge.sleeps) : null),
      ...fact("lodge-bedrooms", "bed-double", "Bedrooms", lodge.bedrooms ? String(lodge.bedrooms) : null),
      ...fact("lodge-bathrooms", "key-round", "Bathrooms", lodge.bathrooms ? String(lodge.bathrooms) : null),
      ...fact("lodge-pets", "dog", "Pets", lodge.pets > 0 ? plural(lodge.pets, "pet") : null),
    ],
  };
}

/**
 * The popup's sections from the card and the details: only rows with a value, and a section only when it has rows. A scraped
 * deal (no saved form) still gets its plain columns; "Flying from" shows only when there are no flight legs to list.
 */
export function buildDetailsView(post: CardPost, details: CommunityPostDetails): DetailsView {
  const stay = details.stay;
  const hasFlights = !!details.flights && details.flights.outbound.length + details.flights.inbound.length > 0;
  const facts: DetailFact[] = [
    ...fact("holiday-type", "tag", "Holiday type", details.packageType),
    ...fact("hotel", "hotel", "Hotel", stay?.hotelName),
    ...fact("stars", "star", "Star rating", stay?.starRating ? `${stay.starRating} star` : null),
    ...fact("destination", "map-pin", "Destination", stay ? place([stay.resort, stay.destination]) : null),
    ...fact("country", "globe", "Country", stay?.country),
    ...fact("board", "utensils", "Board type", stay?.boardBasis ?? post.boardBasis),
    ...fact("room", "bed-double", "Room type", stay?.roomType),
    ...fact("checkin", "clock", "Check-in", stay?.checkInDate ? [shortTravelDate(stay.checkInDate), stay.checkInTime].filter(Boolean).join(" · ") : null),
    ...fact("travel-date", "calendar-days", "Travel date", shortTravelDate(details.travelDate ?? post.travelDate)),
    ...fact("return-date", "calendar-range", "Return date", shortTravelDate(details.returnDate)),
    ...fact("nights", "moon-star", "Nights", details.nights ? String(details.nights) : post.nights ? String(post.nights) : null),
    ...fact("travellers", "users", "Travellers", details.travellers ? travellersText(details.travellers) : null),
    ...fact("transfer", "bus", "Transfer", details.transferType),
    ...fact("flight-meals", "coffee", "Flight meals", details.flightMeals ? "Included" : null),
    ...fact("operator", "package-plus", "Tour operator", details.tourOperator),
    ...fact("flying-from", "plane-takeoff", "Flying from", hasFlights ? null : post.departureAirport),
  ];

  const flights = hasFlights && details.flights
    ? {
        outbound: details.flights.outbound.map((leg, i) => legStop(leg, "out", i)),
        inbound: details.flights.inbound.map((leg, i) => legStop(leg, "back", i)),
      }
    : null;

  const cruise = details.cruise ? cruiseView(details.cruise) : null;
  const lodge = details.lodge ? lodgeView(details.lodge) : null;

  const perPerson = post.pricePerPerson && gbpWhole(post.pricePerPerson) !== "—" ? gbpWhole(post.pricePerPerson) : null;
  const total = post.priceBasis === "total" && post.price && gbpWhole(post.price) !== "—" ? gbpWhole(post.price) : null;

  return {
    facts,
    flights,
    cruise: cruise && (cruise.facts.length > 0 || cruise.itinerary.length > 0) ? cruise : null,
    lodge: lodge && lodge.facts.length > 0 ? lodge : null,
    price: perPerson || total ? { perPerson, total } : null,
  };
}
