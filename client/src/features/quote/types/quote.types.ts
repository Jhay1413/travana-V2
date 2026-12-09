import { z } from "zod";
import type { UpsellRecord } from "@/features/booking/types";

/**
 * Lifecycle bucket for a quote published to the client portal, derived from
 * `portal_added_at`: "active" while inside the PORTAL_ACTIVE_WINDOW_DAYS window,
 * "expired" once past it. Mirrors the server-side type in quote.types.ts.
 */
export type PortalStatus = "all" | "active" | "expired";

/** Days a portal post stays active before it counts as expired. Keep in sync with the server. */
export const PORTAL_ACTIVE_WINDOW_DAYS = 7;

// Enriched extras — include all base type fields plus joined tour_operator_name / airport_name
// so that EnrichedTransfer is structurally assignable to QuoteTransfer, etc.
export const enrichedTransferSchema = z.object({
  id: z.string(),
  booking_ref: z.string().nullable(),
  tour_operator_id: z.string().nullable(),
  pick_up_location: z.string().nullable(),
  drop_off_location: z.string().nullable(),
  pick_up_time: z.string().nullable(),
  drop_off_time: z.string().nullable(),
  is_included_in_package: z.boolean().nullable(),
  cost: z.string().nullable(),
  commission: z.string().nullable(),
  quote_id: z.string().nullable(),
  note: z.string().nullable(),
  tour_operator_name: z.string().nullable().optional(),
});

export const enrichedCarHireSchema = z.object({
  id: z.string(),
  quote_id: z.string().nullable(),
  booking_ref: z.string().nullable(),
  tour_operator_id: z.string().nullable(),
  pick_up_location: z.string().nullable(),
  drop_off_location: z.string().nullable(),
  pick_up_time: z.string().nullable(),
  drop_off_time: z.string().nullable(),
  no_of_days: z.number(),
  driver_age: z.number(),
  is_included_in_package: z.boolean().nullable(),
  cost: z.string().nullable(),
  commission: z.string().nullable(),
  tour_operator_name: z.string().nullable().optional(),
});

export const enrichedAttractionTicketSchema = z.object({
  id: z.string(),
  quote_id: z.string().nullable(),
  booking_ref: z.string().nullable(),
  tour_operator_id: z.string().nullable(),
  ticket_type: z.string().nullable(),
  date_of_visit: z.string().nullable(),
  cost: z.string().nullable(),
  commission: z.string().nullable(),
  number_of_tickets: z.number(),
  is_included_in_package: z.boolean().nullable(),
  tour_operator_name: z.string().nullable().optional(),
});

export const enrichedLoungePassSchema = z.object({
  id: z.string(),
  quote_id: z.string().nullable(),
  booking_ref: z.string().nullable(),
  terminal: z.string().nullable(),
  airport_id: z.string().nullable(),
  date_of_usage: z.string().nullable(),
  tour_operator_id: z.string().nullable(),
  cost: z.string().nullable(),
  commission: z.string().nullable(),
  is_included_in_package: z.boolean().nullable(),
  note: z.string().nullable(),
  airport_name: z.string().nullable().optional(),
  tour_operator_name: z.string().nullable().optional(),
});

export const enrichedAirportParkingSchema = z.object({
  id: z.string(),
  booking_ref: z.string().nullable(),
  quote_id: z.string().nullable(),
  airport_id: z.string().nullable(),
  parking_type: z.string().nullable(),
  parking_date: z.string().nullable(),
  car_make: z.string().nullable(),
  car_model: z.string().nullable(),
  colour: z.string().nullable(),
  car_reg_number: z.string().nullable(),
  duration: z.string().nullable(),
  tour_operator_id: z.string().nullable(),
  is_included_in_package: z.boolean().nullable(),
  cost: z.string().nullable(),
  commission: z.string().nullable(),
  airport_name: z.string().nullable().optional(),
  tour_operator_name: z.string().nullable().optional(),
});

export type EnrichedTransfer = z.infer<typeof enrichedTransferSchema>;
export type EnrichedCarHire = z.infer<typeof enrichedCarHireSchema>;
export type EnrichedAttractionTicket = z.infer<typeof enrichedAttractionTicketSchema>;
export type EnrichedLoungePass = z.infer<typeof enrichedLoungePassSchema>;
export type EnrichedAirportParking = z.infer<typeof enrichedAirportParkingSchema>;

export interface Transaction {
  id: string;
  status: string | null;
  is_active: boolean | null;
  client_id: string | null;
  agent_id: string | null;
  lead_source: string | null;
  user_id: string;
  created_at: string;
  enquiry?: EnquiryTable | null;
  quotes?: Quote[];
  /** All active quotes under the transaction (primary + copies), for the pipeline card duplicate badge/dropdown. */
  quote_variants?: Array<{ id: string; title: string | null; isQuoteCopy?: boolean | null; quote_status?: string | null }>;
  booking?: Booking | null;
  client?: { id: string; name?: string } | null;
  agent?: { id: string; name?: string } | null;
  /** Joined client name, populated server-side on the pipeline endpoints. */
  client_name?: string | null;
  /** True when the deal's client was soft-deleted (pipeline endpoints). */
  client_deleted?: boolean;
  /** Joined deal owner, populated server-side on the pipeline endpoints. */
  assignedUser?: { id: string; firstName: string | null; lastName: string | null; name?: string | null } | null;
  /** Pipeline card priority (server-managed via PATCH /transactions/:id/priority). */
  priority?: "low" | "medium" | "high";
  /** ISO timestamp of the deal's most recent activity, used for the "No activity for N days" card line. */
  last_activity_at?: string;
  /** The deal's next open task, if any — drives the card's task line. */
  next_task?: { id: string; title: string | null; due_date: string | null; user_id: string | null; priority?: "low" | "medium" | "high" | "urgent" } | null;
  /** Pipeline endpoints only: whether the viewing user pinned this deal (server-side, drives column order). */
  pinned?: boolean;
  /** ISO time the viewing user pinned this deal; null when not pinned. */
  pinned_at?: string | null;
}

export interface EnquiryDestination {
  id: string;
  enquiry_id: string;
  destination_id: string;
  name?: string;
  /** Joined name as returned by GET /enquiries/:id (the `name` alias is not populated there). */
  destination_name?: string | null;
}

export interface EnquiryResort {
  id: string;
  enquiry_id: string;
  /** The server returns `resorts_id` (enquiry_resorts column). */
  resorts_id: string;
  /** Legacy alias, not returned by the server. */
  resort_id?: string;
  name?: string;
  /** Joined name as returned by GET /enquiries/:id (the `name` alias is not populated there). */
  resort_name?: string | null;
}

export interface EnquiryAccommodation {
  id: string;
  enquiry_id: string;
  accomodation_id: string;
  name?: string;
  /** Joined name as returned by GET /enquiries/:id (the `name` alias is not populated there). */
  accomodation_name?: string | null;
}

export interface EnquiryBoardBasis {
  id: string;
  enquiry_id: string;
  board_basis_id: string;
  name?: string;
  /** Joined name as returned by GET /enquiries/:id (the `name` alias is not populated there). */
  board_basis_name?: string | null;
}

export interface EnquiryAirport {
  id: string;
  enquiry_id: string;
  airport_id: string;
  name?: string;
  /** Joined name as returned by GET /enquiries/:id (the `name` alias is not populated there). */
  airport_name?: string | null;
}

export interface EnquiryPort {
  id?: string;
  enquiry_id: string;
  port_id: string;
  port_name?: string | null;
  name?: string;
}

export interface EnquiryCruiseLine {
  id?: string;
  enquiry_id: string;
  cruise_line_id: string;
  cruise_line_name?: string | null;
  name?: string;
}

export interface EnquiryCruiseDestination {
  id?: string;
  enquiry_id: string;
  cruise_destination_id: string;
  cruise_destination_name?: string | null;
  name?: string;
}

export interface EnquiryPassenger {
  id: string;
  enquiry_id: string;
  type: string;
  age: number;
}

export interface EnquiryTable {
  id: string;
  transaction_id: string;
  client_id?: string | null;
  holiday_type_id: string;
  accomodation_type_id: string | null;
  travel_date: string | null;
  adults: number | null;
  children: number | null;
  infants: number | null;
  cabin_type: string | null;
  title: string | null;
  flexibility_date: string | null;
  flexible_date: string | null;
  weekend_lodge: string | null;
  accom_min_star_rating: string | null;
  no_of_nights: number | null;
  flexible_nights: number[] | null;
  budget: string | null;
  max_budget: string | null;
  budget_type: string | null;
  no_of_guests: number | null;
  no_of_pets: number | null;
  pre_cruise_stay: number | null;
  post_cruise_stay: number | null;
  status: string | null;
  date_created: string | null;
  date_expiry: string | null;
  is_future_deal: boolean | null;
  future_deal_date: string | null;
  is_active: boolean | null;
  deletion_code: string | null;
  email: string | null;
  user_id?: string;
  holiday_type_name?: string;
  /** Joined destination name, populated server-side on the pipeline endpoints. */
  destination_name?: string | null;
  destinations?: EnquiryDestination[];
  resorts?: EnquiryResort[];
  accommodations?: EnquiryAccommodation[];
  boardBases?: EnquiryBoardBasis[];
  airports?: EnquiryAirport[];
  ports?: EnquiryPort[];
  cruiseLines?: EnquiryCruiseLine[];
  cruiseDestinations?: EnquiryCruiseDestination[];
  passengers?: (EnquiryPassenger | EnquiryPassengerInput)[];
}

export interface Quote {
  id: string;
  transaction_id: string;
  deal_id: string | null;
  holiday_type_id: string;
  sales_price: string | null;
  package_commission: string | null;
  travel_date: string;
  discounts: string | null;
  service_charge: string | null;
  num_of_nights: number;
  pets: number;
  cottage_id: string | null;
  lodge_id: string | null;
  park_id: string | null;
  quote_type: string;
  deal_type: string | null;
  pre_booked_seats: string | null;
  flight_meals: boolean | null;
  infant: number | null;
  child: number | null;
  adult: number | null;
  title: string | null;
  price_per_person: string;
  lodge_type: string | null;
  transfer_type: string;
  quote_status: string | null;
  main_tour_operator_id: string | null;
  date_created: string | null;
  date_expiry: string | null;
  is_future_deal: boolean | null;
  future_deal_date: string | null;
  is_active: boolean | null;
  quote_ref: string | null;
  isQuoteCopy: boolean | null;
  parent_quote_id: string | null;
  isFreeQuote: boolean | null;
  show_on_portal: boolean | null;
  /** When the quote was (last) published to the portal — drives active vs expired. */
  portal_added_at: string | null;
  is_featured: boolean | null;
  not_for_social: boolean | null;
  /** Public share token (set once the quote link has been generated). */
  quote_token?: string | null;
  /** First time the quote was shared, and the channel of the latest share. */
  quote_sent_at?: string | null;
  quote_sent_via?: string | null;
  /** Manual "customer accepted" mark by an agent (undone by clearing both). */
  accepted_at?: string | null;
  accepted_by?: string | null;
  /** Joined fields, populated server-side on the pipeline endpoints. */
  destination_name?: string | null;
  main_tour_operator_name?: string;
  main_tour_operator_logo_url?: string | null;
  flights?: QuoteFlight[];
  accommodations?: QuoteAccommodation[];
  transfers?: QuoteTransfer[];
  carHires?: QuoteCarHire[];
  attractionTickets?: QuoteAttractionTicket[];
  loungePasses?: QuoteLoungePass[];
  airportParkings?: QuoteAirportParking[];
  cruises?: QuoteCruise[];
  passengers?: Passenger[];
  images?: DealImage[];
  tags?: string[];
}

export interface QuoteFlight {
  id: string;
  quote_id: string | null;
  flight_number: string | null;
  flight_ref: string | null;
  departing_airport_id: string | null;
  arrival_airport_id: string | null;
  tour_operator_id: string | null;
  flight_type: string | null;
  departure_date_time: string | null;
  arrival_date_time: string | null;
  is_included_in_package: boolean | null;
  cost: string | null;
  commission: string | null;
  leg_order: number | null;
}

export interface QuoteAccommodation {
  id: string;
  booking_ref: string | null;
  tour_operator_id: string | null;
  no_of_nights: number;
  room_type: string | null;
  board_basis_id: string | null;
  check_in_date_time: string | null;
  stay_type: string | null;
  is_primary: boolean | null;
  is_included_in_package: boolean | null;
  cost: string | null;
  commission: string | null;
  accomodation_id: string | null;
  quote_id: string | null;
  star_rating?: number | null;
}

export interface QuoteTransfer {
  id: string;
  booking_ref: string | null;
  tour_operator_id: string | null;
  pick_up_location: string | null;
  drop_off_location: string | null;
  pick_up_time: string | null;
  drop_off_time: string | null;
  is_included_in_package: boolean | null;
  cost: string | null;
  commission: string | null;
  quote_id: string | null;
  note: string | null;
}

export interface QuoteCarHire {
  id: string;
  quote_id: string | null;
  booking_ref: string | null;
  tour_operator_id: string | null;
  pick_up_location: string | null;
  drop_off_location: string | null;
  pick_up_time: string | null;
  drop_off_time: string | null;
  no_of_days: number;
  driver_age: number;
  is_included_in_package: boolean | null;
  cost: string | null;
  commission: string | null;
}

export interface QuoteAttractionTicket {
  id: string;
  quote_id: string | null;
  booking_ref: string | null;
  tour_operator_id: string | null;
  ticket_type: string | null;
  date_of_visit: string | null;
  cost: string | null;
  commission: string | null;
  number_of_tickets: number;
  is_included_in_package: boolean | null;
}

export interface QuoteLoungePass {
  id: string;
  quote_id: string | null;
  booking_ref: string | null;
  terminal: string | null;
  airport_id: string | null;
  date_of_usage: string | null;
  tour_operator_id: string | null;
  cost: string | null;
  commission: string | null;
  is_included_in_package: boolean | null;
  note: string | null;
}

export interface QuoteAirportParking {
  id: string;
  booking_ref: string | null;
  quote_id: string | null;
  airport_id: string | null;
  parking_type: string | null;
  parking_date: string | null;
  car_make: string | null;
  car_model: string | null;
  colour: string | null;
  car_reg_number: string | null;
  duration: string | null;
  tour_operator_id: string | null;
  is_included_in_package: boolean | null;
  cost: string | null;
  commission: string | null;
}

export interface QuoteCruise {
  id: string;
  tour_operator_id: string | null;
  cruise_line: string | null;
  ship: string | null;
  cruise_date: string | null;
  cabin_type: string | null;
  cabin_number: string | null;
  embarkation: string | null;
  debarkation: string | null;
  cruise_name: string | null;
  pre_cruise_stay: number;
  post_cruise_stay: number;
  quote_id: string | null;
}

export interface Passenger {
  id: string;
  type: string | null;
  age: number;
  quote_id: string | null;
  lounge_pass_id: string | null;
  booking_id: string | null;
}

export interface DealImage {
  id: string;
  image_url: string | null;
  s3Key: string | null;
  owner_type: string | null;
  owner_id: string;
  isPrimary: boolean | null;
}

export interface Booking {
  id: string;
  transaction_id: string;
  /** The quote this booking was converted from, when known. */
  quote_id?: string | null;
  deal_type: string | null;
  pre_booked_seats: string | null;
  flight_meals: boolean | null;
  holiday_type_id: string;
  hays_ref: string;
  supplier_ref: string;
  is_active: boolean | null;
  sales_price: string | null;
  package_commission: string | null;
  travel_date: string;
  title: string | null;
  discounts: string | null;
  service_charge: string | null;
  num_of_nights: number;
  pets: number;
  cottage_id: string | null;
  lodge_id: string | null;
  lodge_type: string | null;
  transfer_type: string | null;
  infant: number;
  child: number;
  adult: number;
  booking_status: string | null;
  main_tour_operator_id: string | null;
  date_created: string | null;
  price_per_person: string | null;
  wallet_credit: string | null;
  /** Joined fields, populated server-side on the pipeline endpoints. */
  destination_name?: string | null;
  main_tour_operator_name?: string;
  main_tour_operator_logo_url?: string | null;
}

// Extended types with joined data from repository
export interface EnrichedQuoteFlight extends QuoteFlight {
  departing_airport_name?: string;
  arrival_airport_name?: string;
  tour_operator_name?: string;
}

export interface EnrichedQuoteAccommodation extends QuoteAccommodation {
  accomodation_name?: string;
  board_basis_name?: string;
  tour_operator_name?: string;
  room_type_name?: string;
}

export interface EnrichedQuoteCruise extends QuoteCruise {
  tour_operator_name?: string;
  itinerary?: { id: string; day_number: number | null; description: string | null; sub_description: string | null }[];
  extras?: { id: string; cruise_extra_id: string | null; name: string | null }[];
}

export interface EnrichedQuote extends Quote {
  /** The booking this quote's deal already has (live, lost or cancelled), or null. Drives the info banner and the convert prompt. */
  deal_booking?: import("@/features/quote/lib/deal-booking").DealBooking | null;
  /** False when the deal is readable but belongs to another shop (writes would be refused with 403). Absent = editable. */
  can_edit?: boolean;
  // Backend-computed customer total = sales_price − discounts + service_charge + extras not included in the package.
  total_price?: string | null;
  /** Sum of the line-item commissions (flights, accommodation, transfers, …); add package_commission for profit. */
  service_commission?: number | string | null;
  /** Cost of the extras not marked "Included in package" (added to total_price). */
  extras_total?: number | string | null;
  /** Name of the agent who manually marked the quote accepted. */
  accepted_by_name?: string | null;
  holiday_type_name?: string;
  main_tour_operator_name?: string;
  lead_source?: string;
  user_id?: string;
  is_test?: boolean;
  // not_for_social is inherited from Quote (boolean | null); redeclaring it as an
  // optional boolean conflicts with the base type.
  country_id?: string | null;
  country_name?: string | null;
  destination_id?: string | null;
  destination_name?: string | null;
  resort_id?: string | null;
  resort_name?: string | null;
  departing_airport_name?: string | null;
  client_id?: string | null;
  lodge_name?: string | null;
  park_name?: string | null;
  park_location?: string | null;
  flights?: EnrichedQuoteFlight[];
  accommodations?: EnrichedQuoteAccommodation[];
  cruises?: EnrichedQuoteCruise[];
  transfers?: EnrichedTransfer[];
  carHires?: EnrichedCarHire[];
  attractionTickets?: EnrichedAttractionTicket[];
  loungePasses?: EnrichedLoungePass[];
  airportParkings?: EnrichedAirportParking[];
  tags?: string[];
  // Travel deal fields (joined from travel_deal table)
  dealId?: string | null;
  onlySocialsId?: string | null;
  /** Accounts the post was scheduled to; null = legacy single Facebook Page. */
  onlySocialsTargets?: { accountId: number; platform: string }[] | null;
  postSchedule?: string | null;
}

export interface EnrichedBooking extends Booking {
  /** False when the deal is readable but belongs to another shop (writes would be refused with 403). Absent = editable. */
  can_edit?: boolean;
  // Backend-computed customer total = sales_price − discounts + service_charge + extras not included in the package.
  total_price?: string | null;
  /** Sum of the line-item commissions (flights, accommodation, transfers, …); add package_commission for profit. */
  service_commission?: number | string | null;
  /** Cost of the extras not marked "Included in package" (added to total_price). */
  extras_total?: number | string | null;
  /** Name of the deal owner (the agent who owns the transaction). */
  owner_name?: string | null;
  holiday_type_name?: string;
  main_tour_operator_name?: string;
  lead_source?: string;
  user_id?: string;
  country_id?: string | null;
  country_name?: string | null;
  destination_id?: string | null;
  destination_name?: string | null;
  resort_id?: string | null;
  resort_name?: string | null;
  departing_airport_name?: string | null;
  client_id?: string | null;
  tags?: string[];
  flights?: EnrichedQuoteFlight[];
  accommodations?: EnrichedQuoteAccommodation[];
  transfers?: EnrichedTransfer[];
  carHires?: EnrichedCarHire[];
  attractionTickets?: EnrichedAttractionTicket[];
  loungePasses?: EnrichedLoungePass[];
  airportParkings?: EnrichedAirportParking[];
  cruises?: EnrichedQuoteCruise[];
  passengers?: Passenger[];
  images?: DealImage[];
  hasReferral?: boolean;
  upsells?: UpsellRecord[];
}

export interface TransactionNote {
  id: string;
  description: string | null;
  content: string | null;
  agent_id: string | null;
  user_id: string | null;
  author_name: string | null;
  createdAt: string;
  parent_id: string | null;
  transaction_id: string | null;
  client_id?: string | null;
}

export interface EnquiryPassengerInput {
  type: string;
  age?: number;
}

export interface EnquiryRelations {
  destinations?: string[];
  resorts?: string[];
  accommodations?: string[];
  boardBases?: string[];
  departureAirports?: string[];
  notes?: string;
  passengers?: EnquiryPassengerInput[];
}

export interface FlightRelationData {
  departing_airport_id?: string;
  arrival_airport_id?: string;
  departure_date_time?: string;
  arrival_date_time?: string;
  is_included_in_package?: boolean;
  flight_number?: string;
  flight_ref?: string;
  tour_operator_id?: string;
  cost?: string;
  commission?: string;
}

export interface AccommodationRelationData {
  accomodation_id?: string;
  board_basis_id?: string;
  no_of_nights?: number;
  check_in_date_time?: string;
  is_included_in_package?: boolean;
  is_primary?: boolean;
  star_rating?: number | null;
  room_type?: string;
  stay_type?: string;
  booking_ref?: string;
  tour_operator_id?: string;
  cost?: string;
  commission?: string;
}

export interface WithRelations {
  outboundFlight?: FlightRelationData;
  inboundFlight?: FlightRelationData;
  outboundConnectingLegs?: FlightRelationData[];
  inboundConnectingLegs?: FlightRelationData[];
  primaryAccommodation?: AccommodationRelationData;
  images?: string[];
}

export interface CreateTransactionData {
  client_id?: string;
  agent_id?: string;
  lead_source?: string;
  user_id: string;
  is_test?: boolean;
  /** Only used for updates (e.g. the pipeline board's stage-transition fallback). */
  status?: string;
  enquiry?: Partial<EnquiryTable> & EnquiryRelations;
  quote?: Partial<CreateQuoteData> & WithRelations;
  booking?: Partial<Booking> & WithRelations;
}

export interface CreateQuoteData {
  source_quote_id?: string;
  transaction_id: string;
  holiday_type_id: string;
  travel_date: string;
  quote_type: string;
  num_of_nights?: number;
  adult?: number;
  child?: number;
  infant?: number;
  sales_price?: string;
  package_commission?: string;
  title?: string;
  price_per_person?: string;
  transfer_type?: string;
  pre_booked_seats?: string;
  flight_meals?: boolean;
  main_tour_operator_id?: string;
  quote_status?: string;
  lodge_id?: string;
  lodge_type?: string;
  cottage_id?: string;
  pets?: number;
  discounts?: string;
  service_charge?: string;
  lead_source?: string;
  quote_link?: string;
  country?: string;
  destination?: string;
  resort?: string;
  cruiseTitle?: string;
  cruiseLine?: string;
  shipName?: string;
  cruiseDate?: string;
  cabinType?: string;
  embarkation?: string;
  debarkation?: string;
  cruiseExtras?: string;
  cruiseOnly?: boolean;
  parkName?: string;
  outboundFlight?: Record<string, unknown>;
  inboundFlight?: Record<string, unknown>;
  outboundConnectingLegs?: Record<string, unknown>[];
  inboundConnectingLegs?: Record<string, unknown>[];
  primaryAccommodation?: Record<string, unknown>;
  images?: string[];
  not_for_social?: boolean;
}

export interface QuoteFilters {
  status?: string;
  transactionId?: string;
}
