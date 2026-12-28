/** What a staff member sees in the "View details" popup of a Community post. Catalogue ids are already names. No money beyond the card's price. */

export interface CommunityAirportDetail {
  /** IATA code, "" when the catalogue row has none. */
  code: string;
  name: string;
}

/** One flight leg (a direct flight, or one connecting leg). */
export interface CommunityFlightLegDetail {
  from: CommunityAirportDetail | null;
  to: CommunityAirportDetail | null;
  /** YYYY-MM-DD */
  departDate: string | null;
  /** HH:mm */
  departTime: string | null;
  arriveDate: string | null;
  arriveTime: string | null;
  flightNumber: string | null;
}

export interface CommunityStayDetail {
  hotelName: string | null;
  /** 1-5, null when not set. */
  starRating: number | null;
  resort: string | null;
  destination: string | null;
  country: string | null;
  boardBasis: string | null;
  roomType: string | null;
  checkInDate: string | null;
  checkInTime: string | null;
}

export interface CommunityCruiseItineraryDay {
  day: number;
  description: string;
  subDescription: string | null;
}

export interface CommunityCruiseDetail {
  title: string | null;
  line: string | null;
  ship: string | null;
  sailingDate: string | null;
  cabinType: string | null;
  embarkation: string | null;
  debarkation: string | null;
  extras: string | null;
  cruiseOnly: boolean;
  preStayNights: number;
  postStayNights: number;
  itinerary: CommunityCruiseItineraryDay[];
}

export interface CommunityLodgeDetail {
  parkName: string | null;
  parkLocation: string | null;
  lodgeName: string | null;
  sleeps: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  /** Pets in the quote (0 = none). */
  pets: number;
}

export interface CommunityPostDetails {
  id: string;
  /** Holiday type name ("Package Holiday", "Cruise Package"...). */
  packageType: string | null;
  tourOperator: string | null;
  /** YYYY-MM-DD */
  travelDate: string | null;
  /** travelDate + nights, YYYY-MM-DD. */
  returnDate: string | null;
  nights: number | null;
  /** From the saved form only; null for a scraped deal. */
  travellers: { adults: number; children: number; infants: number } | null;
  transferType: string | null;
  flightMeals: boolean | null;
  stay: CommunityStayDetail | null;
  /** Null when there are no flight legs. */
  flights: { outbound: CommunityFlightLegDetail[]; inbound: CommunityFlightLegDetail[] } | null;
  cruise: CommunityCruiseDetail | null;
  lodge: CommunityLodgeDetail | null;
}
