import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellHolidayKind, IsellImportClientCandidate, IsellImportProblemCode, IsellImportReview } from "@shared/isell-import/isell-import.contract";
import type { IsellOverview, IsellPassengerType } from "@shared/isell-import/isell-overview.contract";

/** One lodge row of the catalogue with its park (for matching an iSell hotel against hot tub lodges). */
export interface LodgeCandidateRow {
  lodgeId: string;
  lodgeName: string | null;
  lodgeCode: string | null;
  parkId: string | null;
  parkName: string | null;
  parkLocation: string | null;
  parkCity: string | null;
  parkCounty: string | null;
  createdAt: Date | null;
}

/** The catalogue lodge for the hotel: one found, or several that fit (the staff pick). Null = no lodge by that name and place. */
export type LodgeLookup = { state: "matched"; lodgeId: string; parkId: string | null } | { state: "ambiguous" };

/** One iSell hotel matched against the catalogue (same order as the hotel elements of the booking). */
export interface HotelMatch {
  accommodationId: string | null;
  boardBasisId: string | null;
}

/** What Travana's catalogue and the agency's lists know about the names in the iSell booking (ids only, nothing is ever created). */
export interface ImportLookups {
  /** Active holiday types, by name (the three kinds are found by name, like the quote form does). */
  holidayTypes: ReadonlyArray<{ id: string; name: string }>;
  /** The agency's linked tour operator for the main element's supplier, or null. */
  operatorId: string | null;
  accommodationId: string | null;
  boardBasisId: string | null;
  /** IATA code -> airport id (null = not in the catalogue). */
  airportIds: Record<string, string | null>;
  /** The lodge the hotel is (hot tub break), when the catalogue has one. */
  lodge?: LodgeLookup | null;
  /** The operator resolved for the main supplier mostly sells hot tub breaks in this agency (suggestion only). */
  suggestHotTub?: boolean;
  /** Every hotel element of the booking against the catalogue, in booking order (cruise stays and extra hotels). */
  hotelMatches?: HotelMatch[];
  /** The agency's operator for each hotel element's supplier (same resolution as the main operator), in booking order. */
  hotelOperatorIds?: Array<string | null>;
  /** The catalogue's cruise line and ship names for this cruise (exact names as the form's pickers list them). */
  cruiseLineName?: string | null;
  cruiseShipName?: string | null;
}

/** A hotel's or resort's place in the catalogue (the booking form's Country > Destination > Resort pickers). Null = the chain stops. */
export interface CatalogueLocation {
  countryId: string | null;
  destinationId: string | null;
  resortId: string | null;
}

/** What the app does about the client: an existing one (picked or the only match), a new one, or ask the staff. */
export type ClientResolution = { kind: "existing"; clientId: string } | { kind: "new" } | { kind: "ambiguous" }
  /** Exactly one candidate, but not clearly the same person: the staff check it. */
  | { kind: "check" };

export interface PlannedPassenger {
  title: string | null;
  firstName: string;
  surname: string;
  dateOfBirth: string | null;
  type: IsellPassengerType;
  isLead: boolean;
}

export interface PlannedLead {
  title: string | null;
  firstName: string;
  surname: string;
  dateOfBirth: string | null;
  email: string | null;
  /** The 11-digit UK form, or null (only allowed when an existing client is used). */
  phone: string | null;
}

export interface PlannedFlight {
  flightNumber: string | null;
  departingAirportId: string;
  arrivalAirportId: string;
  /** ISO local date-time, YYYY-MM-DDTHH:MM. */
  departureDateTime: string | null;
  arrivalDateTime: string | null;
}

export interface PlannedAccommodation {
  accommodationId: string;
  boardBasisId: string | null;
  roomType: string | null;
  checkIn: string | null;
  nights: number;
  bookingRef: string | null;
  tourOperatorId: string | null;
}

export interface PlannedTransfer {
  bookingRef: string | null;
  note: string | null;
}

export interface ImportPlan {
  holidayKind: IsellHolidayKind;
  holidayTypeId: string;
  lead: PlannedLead;
  /** Everyone travelling except the lead (the lead is the client). */
  otherPassengers: PlannedPassenger[];
  /** The booking_table columns (decimal money as text). */
  booking: {
    hays_ref: string;
    supplier_ref: string;
    holiday_type_id: string;
    travel_date: string;
    num_of_nights: number;
    adult: number;
    child: number;
    infant: number;
    sales_price: string;
    package_commission: string;
    discounts: string;
    service_charge: string;
    price_per_person: string;
    transfer_type: string;
    main_tour_operator_id: string | null;
    /** Hot tub break: the catalogue lodge. */
    lodge_id?: string | null;
  };
  /** London day (YYYY-MM-DD) the booking was made in iSell: becomes date_created. */
  bookedOn: string;
  outboundFlight: PlannedFlight | null;
  inboundFlight: PlannedFlight | null;
  outboundConnectingLegs: PlannedFlight[];
  inboundConnectingLegs: PlannedFlight[];
  primaryAccommodation: PlannedAccommodation | null;
  transfers: PlannedTransfer[];
  childAges: number[];
  dueDate: string | null;
}

export interface PlanResult {
  problems: IsellImportProblemCode[];
  /** Set only when there is no problem left. */
  plan: ImportPlan | null;
  /** Names iSell shows that did not match (for the check screen). */
  unmatched: { tourOperator: string | null; hotel: string | null; boardBasis: string | null; airports: string[] };
  /** Index (in overview.passengers) of the lead, or null while it is unsettled. */
  leadIndex: number | null;
}

/** The sealed JSON kept for a needs_review import (personal data: passengers, contact details). */
export interface ImportBlob {
  v: 1;
  overview: IsellOverview;
  read: IsellBookingRead;
  clientCandidates: IsellImportClientCandidate[];
  /** What the check screen shows (computed when the import stopped). */
  review: IsellImportReview;
}
