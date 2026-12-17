// Pure helpers that read a free-quote card row. Shared so the server builds the same generate parameters
// as the Social Posts board (community "Add to social posts" generates server-side).

/** The generate-post request fields built from a quote. */
export interface GeneratePostParams {
  quoteId: string;
  title: string;
  destination: string;
  nights: number;
  boardBasis?: string;
  departureAirport?: string;
  transferType?: string;
  salesPrice?: string;
  pricePerPerson?: string;
  travelDate: string;
  quoteType?: string;
  lodgeName?: string;
  parkName?: string;
  parkLocation?: string;
  tourOperator?: string;
}

/** The slice of a free-quote card row (client EnrichedQuote) that these helpers read. */
export interface QuoteCardFieldsInput {
  id: string;
  title?: string | null;
  travel_date?: string | null;
  quote_type?: string | null;
  num_of_nights: number;
  country_name?: string | null;
  destination_name?: string | null;
  park_name?: string | null;
  park_location?: string | null;
  lodge_name?: string | null;
  transfer_type?: string | null;
  sales_price?: string | null;
  price_per_person?: string | null;
  main_tour_operator_name?: string | null;
  departing_airport_name?: string | null;
  accommodations?: { accomodation_name?: string | null; board_basis_name?: string | null }[] | null;
  flights?:
    | { flight_type?: string | null; leg_order?: number | null; departing_airport_name?: string | null }[]
    | null;
}

export function getDepartingAirport(q: QuoteCardFieldsInput): string {
  const flights = q.flights ?? [];
  const outbound =
    flights.find((f) => f.flight_type === "outbound" && (f.leg_order === 0 || f.leg_order === null)) ??
    flights.find((f) => f.flight_type === "outbound") ??
    flights[0];
  return outbound?.departing_airport_name || q.departing_airport_name || "—";
}

export function getBoardBasis(q: QuoteCardFieldsInput): string {
  if (q.accommodations && q.accommodations.length > 0) return q.accommodations[0].board_basis_name || "—";
  return "—";
}

/** Request params for generating a post from a quote, or an error message when it cannot be generated. */
export function buildGenerateParams(q: QuoteCardFieldsInput): GeneratePostParams | { error: string } {
  if (!q.travel_date) return { error: "Cannot generate post — travel date is missing" };
  const isHotTub = q.quote_type === "hot_tub_break";
  const destination = isHotTub
    ? [q.park_name, q.park_location].filter(Boolean).join(", ") || "Unknown"
    : [q.country_name, q.destination_name].filter(Boolean).join(", ") || "Unknown";
  const nights = q.num_of_nights > 0 ? q.num_of_nights : 1;
  const boardBasis = !isHotTub && getBoardBasis(q) !== "—" ? getBoardBasis(q) : undefined;
  const departureAirport = !isHotTub && getDepartingAirport(q) !== "—" ? getDepartingAirport(q) : undefined;
  return {
    quoteId: q.id,
    title: q.title || "Holiday Deal",
    destination,
    nights,
    boardBasis,
    departureAirport,
    transferType: q.transfer_type || undefined,
    salesPrice: q.sales_price || undefined,
    pricePerPerson: q.price_per_person || undefined,
    travelDate: q.travel_date,
    quoteType: q.quote_type ?? undefined,
    lodgeName: q.lodge_name || undefined,
    parkName: q.park_name || undefined,
    parkLocation: q.park_location || undefined,
    tourOperator: q.main_tour_operator_name || undefined,
  };
}
