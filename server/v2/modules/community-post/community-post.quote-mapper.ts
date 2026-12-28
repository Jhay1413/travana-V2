import type { CommunityPost } from "@shared/schema";
import { buildQuotePayload, type QuoteFormValues, type QuotePayload } from "@shared/quote-form/quote-create-payload";
import { AppError } from "../../utils/error-handler";
import type { jsonMapperService } from "../json-mapper/json-mapper.service";
import type { SocialQuotePayload } from "../quote/quote.service";

/** The ids the Import Deal mapper resolved from the post's plain text. */
export type CommunityMappedIds = Awaited<ReturnType<typeof jsonMapperService.mapJsonToIds>>;

/** The quote's holiday type for a scraper deal. */
export const COMMUNITY_HOLIDAY_TYPE_NAME = "Package Holiday";
/** A scraper deal says nothing about who travels; a social quote is priced for two adults. */
export const COMMUNITY_ASSUMED_ADULTS = 2;

export interface CommunityQuoteMapping {
  payload: SocialQuotePayload;
  warnings: string[];
}

/**
 * A community post can only become a quote when it has a travel date and its price (if any) is in pounds. Both are 422
 * (the data cannot be used), never a silent default.
 */
export function assertCommunityPostUsable(post: Pick<CommunityPost, "travel_date" | "currency">): string {
  if (!post.travel_date) throw new AppError("This deal has no travel date, so it cannot be added", 422);
  if (post.currency.toUpperCase() !== "GBP") throw new AppError("Only deals priced in pounds (GBP) can be added", 422);
  return post.travel_date;
}

// A Date, parsed as the quote form's own "YYYY-MM-DDT00:00:00" string is when the create endpoint reads it.
const atMidnight = (date: string): Date => new Date(`${date}T00:00:00`);
const orUndefined = (id: string | null | undefined): string | undefined => (id ? id : undefined);

/** The airport text as a code too when it is one (the mapper looks a code up before a name). */
function airportCode(text: string): string | undefined {
  return /^[A-Za-z]{3}$/.test(text.trim()) ? text.trim().toUpperCase() : undefined;
}

/** The text a scraper deal gives the Import Deal mapper. */
export function ingestMapperInput(post: CommunityPost): Parameters<typeof jsonMapperService.mapJsonToIds>[0] {
  const departure = post.departure_airport?.trim() ?? "";
  return {
    country: post.country ?? undefined,
    destination: post.destination ?? undefined,
    accommodation: post.hotel_name ?? undefined,
    boardBasis: post.board_basis ?? undefined,
    tourOperator: post.tour_operator ?? undefined,
    outboundDepartAirportName: departure || undefined,
    outboundDepartAirport: departure ? airportCode(departure) : undefined,
    quoteTitle: post.title,
  };
}

/**
 * The quote form's own commission rule (client pricing.ts commissionForOperator): price x the agency's % for the operator / 100,
 * less discount, plus service charge, 2 d.p. No rate (no operator, or none set) = 0.
 */
export function commissionFromRate(price: number, commissionPercent: number | null, discount = 0, serviceCharge = 0): number {
  if (commissionPercent === null || !Number.isFinite(commissionPercent)) return 0;
  const raw = (price * commissionPercent) / 100 - discount + serviceCharge;
  return Math.round((raw + Number.EPSILON) * 100) / 100;
}

/** Sales price and per-person price for two adults from the post's one price (pounds only). */
export function pricesForTwoAdults(price: string | null, basis: string | null): { sales: string; perPerson: string } | null {
  if (price === null) return null;
  const amount = Number(price);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const sales = basis === "total" ? amount : amount * COMMUNITY_ASSUMED_ADULTS;
  return { sales: sales.toFixed(2), perPerson: (sales / COMMUNITY_ASSUMED_ADULTS).toFixed(2) };
}

/**
 * The create-quote payload for a scraper deal (no saved form): Package Holiday for two adults, the hotel, board, operator and
 * departure airport the Import Deal mapper resolved, an outbound flight on the travel date, the deal link as the quote
 * reference. Unresolved names are left blank (the mapper's warnings are passed on). Commission follows the agency's % for the operator (0 when none).
 */
export function buildQuoteFromIngest(
  post: CommunityPost,
  ids: CommunityMappedIds,
  holidayTypeId: string,
  imageUrls: readonly string[],
  /** The agency's commission % for the resolved operator, or null (no operator / none set). */
  commissionPercent: number | null,
): CommunityQuoteMapping {
  const travelDate = assertCommunityPostUsable(post);
  const warnings = [...ids.warnings];
  const nights = post.nights && post.nights > 0 ? post.nights : 1;
  if (!post.nights || post.nights < 1) warnings.push("The deal has no number of nights, so the quote was set to 1 night. Please check it.");
  const prices = pricesForTwoAdults(post.price, post.price_basis);
  if (!prices) warnings.push("The deal has no price, so the quote price was left at 0. Please check it.");

  // Country, destination and resort are not quote columns: they follow from the hotel the mapper resolved.
  const payload: SocialQuotePayload = {
    holiday_type_id: holidayTypeId,
    travel_date: travelDate,
    quote_type: "manual",
    quote_status: "quoted",
    title: post.title,
    quote_ref: post.deal_url || undefined,
    num_of_nights: nights,
    adult: COMMUNITY_ASSUMED_ADULTS,
    child: 0,
    infant: 0,
    sales_price: prices?.sales ?? "0.00",
    price_per_person: prices?.perPerson ?? "0.00",
    package_commission: String(commissionFromRate(Number(prices?.sales ?? 0), commissionPercent)),
    transfer_type: "None",
    flight_meals: false,
    not_for_social: false,
    // Created inactive: the copy goes live only once its stamped post exists (see the community service).
    is_active: false,
    main_tour_operator_id: orUndefined(ids.tourOperatorId),
    images: [...imageUrls],
    pets: 0,
    childAges: [],
    ...(ids.outboundDepartAirportId
      ? {
          outboundFlight: {
            departing_airport_id: ids.outboundDepartAirportId,
            arrival_airport_id: null,
            departure_date_time: atMidnight(travelDate),
            arrival_date_time: null,
            flight_number: null,
          },
        }
      : {}),
    ...(ids.accommodationId
      ? {
          primaryAccommodation: {
            accomodation_id: ids.accommodationId,
            board_basis_id: ids.boardBasisId || null,
            room_type: null,
            no_of_nights: nights,
            check_in_date_time: atMidnight(travelDate),
          },
        }
      : {}),
  };
  return { payload, warnings };
}

/**
 * The ONE adapter between the quote form's request body (CreateQuoteData, string dates, loose rows) and the server's create
 * payload (InsertQuote + relation rows). The form builder produces exactly what the create-quote endpoint already accepts
 * from the client, so the cast is safe; the keys the endpoint ignores or a community copy must not carry (lead source, tags,
 * country/destination/resort) are removed first, and the copy is created inactive.
 */
export function toSocialQuotePayload(built: QuotePayload, imageUrls: readonly string[]): SocialQuotePayload {
  const { lead_source: _leadSource, tags: _tags, country: _country, destination: _destination, resort: _resort, ...rest } = built as QuotePayload & { tags?: string[] };
  return { ...rest, quote_status: "quoted", not_for_social: false, is_active: false, images: [...imageUrls] } as unknown as SocialQuotePayload;
}

/** Every form field with its empty value, so a saved form with missing keys still builds. A new field breaks the build here. */
const FORM_DEFAULTS: QuoteFormValues = {
  packageType: "", quoteTitle: "", quoteLink: "", leadSource: "", status: "draft", tourOperatorId: "",
  travelDate: "", nights: 7, passengersAdults: 2, passengersChildren: 0, passengersInfants: 0, childAges: [],
  transferType: "None", preBookedSeats: "", flightMeals: "No",
  country: "", destination: "", resort: "", accommodationId: "", boardBasisId: "", checkInDate: "", checkInTime: "",
  roomType: "", starRating: "", flightExtra: false,
  outboundDepartAirportId: "", outboundArriveAirportId: "", outboundDepartDate: "", outboundDepartTime: "",
  outboundArriveDate: "", outboundArriveTime: "", outboundFlightNumber: "", outboundConnectingLegs: [],
  inboundDepartAirportId: "", inboundArriveAirportId: "", inboundDepartDate: "", inboundDepartTime: "",
  inboundArriveDate: "", inboundArriveTime: "", inboundFlightNumber: "", inboundConnectingLegs: [],
  parkId: "", lodgeId: "", pets: 0,
  cruiseTitle: "", cruiseLine: "", shipName: "", cruiseDate: "", cabinType: "", cabinNumber: "", embarkation: "",
  debarkation: "", cruiseExtras: "", cruiseOnly: false, preCruiseStay: 0, postCruiseStay: 0, cruiseItinerary: [],
  price: 0, commission: 0, discount: 0, serviceCharge: 0, pricePerPerson: 0,
  transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], extraAccommodations: [],
  tags: [], is_test: false, not_for_social: false,
};

/** A saved value is kept only when it has the type the form expects (numbers may arrive as numeric text). */
function coerceLike(fallback: unknown, value: unknown): unknown {
  if (Array.isArray(fallback)) return Array.isArray(value) ? value : fallback;
  if (typeof fallback === "number") {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
    return fallback;
  }
  return typeof value === typeof fallback ? value : fallback;
}

/** The Deal finder's saved form over the empty form; anything of the wrong type falls back to empty. */
export function mergeSavedFormValues(saved: Record<string, unknown>): QuoteFormValues {
  const merged: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(FORM_DEFAULTS)) merged[key] = coerceLike(fallback, saved[key]);
  return merged as unknown as QuoteFormValues;
}

/**
 * The saved form's pre- and post-cruise hotel rows (marked cruiseStay). They belong to the cruise itself, so they are the one kind
 * of extra accommodation a community copy keeps; every ordinary extra is dropped.
 */
export function cruiseStayRows(rows: QuoteFormValues["extraAccommodations"]): QuoteFormValues["extraAccommodations"] {
  return rows.filter((row) => Boolean(row) && typeof row === "object" && (row.cruiseStay === "pre" || row.cruiseStay === "post"));
}

/**
 * The create-quote payload for a Deal finder's post: its saved form goes through the same builder as the quote form, so the
 * quote is exactly what the form describes. Dropped: extras (except a cruise's pre / post hotel stays) and tags; commission is recomputed from the agency's rate and the lead source cleared;
 * the quote is "quoted" and open to social. `operatorId` is the form's tour operator AFTER the caller applied the agency
 * operator rule (linked, auto-linked, or null = blank).
 */
export function buildQuoteFromFormValues(
  post: CommunityPost,
  saved: Record<string, unknown>,
  /** The form's own package type, or the Package Holiday type when the form has none. */
  holidayType: { id: string; name: string },
  imageUrls: readonly string[],
  operatorId: string | null,
  /** The agency's commission % for `operatorId`, or null (no operator / none set). The form's own commission is never used. */
  commissionPercent: number | null,
): CommunityQuoteMapping {
  const travelDate = assertCommunityPostUsable(post);
  const values = mergeSavedFormValues(saved);
  const filled: QuoteFormValues = {
    ...values,
    packageType: holidayType.id,
    travelDate,
    tourOperatorId: operatorId ?? "",
    quoteLink: values.quoteLink || post.deal_url || "",
    quoteTitle: values.quoteTitle || post.title,
    commission: commissionFromRate(values.price, commissionPercent, values.discount, values.serviceCharge),
    leadSource: "",
    transfers: [],
    carHires: [],
    attractionTickets: [],
    loungePasses: [],
    airportParkings: [],
    extraAccommodations: cruiseStayRows(values.extraAccommodations),
    tags: [],
    not_for_social: false,
  };
  const built = buildQuotePayload(filled, [holidayType]);
  return { payload: toSocialQuotePayload(built, imageUrls), warnings: [] };
}
