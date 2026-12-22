// "New booking from HAY": staff type a HAY reference, Travana's own iSell reader reads the booking and Travana creates the deal,
// client and BOOKED booking. Shared by the server and (later) the client. Money is whole pence, dates are ISO (YYYY-MM-DD).
// Nothing here carries card data. A review (needs_review) holds personal data and only travels to staff who may see it.

import type { IsellPassengerType } from "./isell-overview.contract";

export const ISELL_IMPORT_STATUSES = ["reading", "created", "needs_review", "failed", "cancelled"] as const;
export type IsellImportStatus = (typeof ISELL_IMPORT_STATUSES)[number];

/** An import in one of these states blocks a second import of the same HAY (the unique partial index). */
export const ISELL_IMPORT_OPEN_STATUSES = ["reading", "needs_review"] as const satisfies readonly IsellImportStatus[];

/** Who may use "New booking from HAY" (shop staff; never homeworkers, referral agents or social media managers). */
export const ISELL_IMPORT_ROLES = ["org_admin", "branch_manager", "agent"] as const;

export const ISELL_IMPORT_LIMITS = {
  /** How long the encrypted review data is kept. */
  reviewDays: 7,
  /** The list shows imports of the last this many days. */
  listDays: 30,
  listMax: 100,
  /** At most this many imports per agency in the window (a runaway loop must never hammer iSell or lock the login). */
  perWindow: 20,
  windowMinutes: 10,
  /** Longest free text accepted from the review form. */
  textMax: 200,
} as const;

/** Why an import stops at the check screen. Each has a staff choice on the review. */
export const ISELL_IMPORT_PROBLEM_CODES = [
  "CLIENT_MATCH_MULTIPLE",
  "CLIENT_MATCH_CHECK",
  "LEAD_MISSING",
  "LEAD_NAME_MISSING",
  "LEAD_PHONE_MISSING",
  "PASSENGERS_MISSING",
  "CHILD_AGE_MISSING",
  "SUPPLIER_REF_MISSING",
  "HOLIDAY_TYPE_UNKNOWN",
  "TOUR_OPERATOR_UNKNOWN",
  "ACCOMMODATION_UNKNOWN",
  "BOARD_BASIS_UNKNOWN",
  "AIRPORT_UNKNOWN",
  "MONEY_MISSING",
  "ELEMENTS_MISSING",
  "ELEMENT_NOT_READ",
  "ELEMENT_FROM_AI",
  "LODGE_UNKNOWN",
  "HOLIDAY_TYPE_SUGGESTED",
  "CRUISE_LINE_UNKNOWN",
  "CRUISE_USE_BOOKING_FORM",
  "ACCOMMODATION_WILL_BE_ADDED",
  "LOCATION_CHOSEN_BY_AI",
] as const;
export type IsellImportProblemCode = (typeof ISELL_IMPORT_PROBLEM_CODES)[number];

/** Why an import ended as failed (nothing was written). */
export const ISELL_IMPORT_FAILURE_CODES = [
  "ISELL_BOOKING_CANCELLED",
  "ISELL_BOOKING_NOT_FOUND",
  "ISELL_NO_ACCESS",
  "ISELL_WRONG_AGENCY",
  "ISELL_READ_FAILED",
  "ISELL_UNAVAILABLE",
  "ISELL_BUSY",
  "CREATE_FAILED",
] as const;
export type IsellImportFailureCode = (typeof ISELL_IMPORT_FAILURE_CODES)[number];

export type IsellImportCode = IsellImportProblemCode | IsellImportFailureCode;

export const ISELL_IMPORT_MESSAGES: Record<IsellImportCode, string> = {
  CLIENT_MATCH_MULTIPLE: "More than one client in Travana matches the lead passenger. Pick the right one, or create a new client.",
  CLIENT_MATCH_CHECK: "A client in Travana may be the same person, but the name does not clearly match. Check, then use that client or create a new one.",
  LEAD_MISSING: "iSell does not mark a lead passenger. Pick which passenger leads.",
  LEAD_NAME_MISSING: "The lead passenger has no first or last name in iSell.",
  LEAD_PHONE_MISSING: "The lead passenger has no usable UK phone number in iSell. Enter one.",
  PASSENGERS_MISSING: "iSell shows no passengers on this booking.",
  CHILD_AGE_MISSING: "A child has no date of birth in iSell. Enter the child's age.",
  SUPPLIER_REF_MISSING: "iSell shows no operator reference for the main holiday. Enter the supplier reference.",
  HOLIDAY_TYPE_UNKNOWN: "Travana could not tell whether this is a package, hotel only or flight only. Pick the holiday type.",
  TOUR_OPERATOR_UNKNOWN: "The tour operator is not in your agency's list. Pick it (nothing is added automatically).",
  ACCOMMODATION_UNKNOWN: "The hotel is not in Travana's catalogue. Pick it (nothing is added automatically).",
  BOARD_BASIS_UNKNOWN: "The board basis is not in Travana's catalogue. Pick it (nothing is added automatically).",
  AIRPORT_UNKNOWN: "An airport is not in Travana's catalogue. Pick it (nothing is added automatically).",
  MONEY_MISSING: "iSell's Total Cost or Profit could not be read. Check the figures in iSell.",
  ELEMENTS_MISSING: "iSell shows no holiday on this booking.",
  ELEMENT_NOT_READ: "Part of this booking in iSell could not be read, so it was left out. Check it before creating.",
  ELEMENT_FROM_AI: "Part of this booking was read by Travana's AI. Check it before creating.",
  LODGE_UNKNOWN: "The lodge is not in Travana's catalogue (or more than one lodge fits). Pick the park and the lodge (nothing is added automatically).",
  HOLIDAY_TYPE_SUGGESTED: "Looks like a hot tub break — check the holiday type and pick the lodge.",
  CRUISE_LINE_UNKNOWN: "The cruise line or ship is not in Travana's catalogue. Pick it (nothing is added automatically).",
  ACCOMMODATION_WILL_BE_ADDED: "New — added when you save.",
  LOCATION_CHOSEN_BY_AI: "Chosen by AI — check.",
  CRUISE_USE_BOOKING_FORM: "This is a cruise. Create it from the booking form with Fill from iSell, so the cabin, ports and hotel stays can be checked.",
  ISELL_BOOKING_CANCELLED: "This booking is cancelled in iSell, so it was not imported.",
  ISELL_BOOKING_NOT_FOUND: "iSell has no booking with this reference.",
  ISELL_NO_ACCESS: "iSell says your login may not open this booking. It may belong to another branch or agency.",
  ISELL_WRONG_AGENCY: "This booking belongs to another agency in iSell, so it was not imported.",
  ISELL_READ_FAILED: "Travana could not read this booking from iSell. Try again, or contact support if it keeps happening.",
  ISELL_UNAVAILABLE: "iSell did not answer. Try again in a minute.",
  ISELL_BUSY: "iSell is busy with another import for your agency. Try again in a moment.",
  CREATE_FAILED: "The booking could not be created. Nothing was saved. Try again, or contact support.",
};

export const ISELL_IMPORT_ERROR_CODES = {
  /** 409: a booking in this agency already carries the HAY (the body says where, when the caller may open it). */
  alreadyInTravana: "HAY_ALREADY_IN_TRAVANA",
  /** 403/409: the agency's iSell reader is not set up, paused or not on the plan (see requestBlock). */
  readerNotReady: "ISELL_IMPORT_READER_NOT_READY",
  /** 410: the 7-day review hold ran out. */
  reviewExpired: "ISELL_IMPORT_REVIEW_EXPIRED",
  /** 429: too many imports for this agency in a short time. */
  rateLimited: "ISELL_IMPORT_RATE_LIMITED",
  /** 429: iSell asked Travana to slow down, or another import is reading iSell for this agency right now. */
  busy: "ISELL_IMPORT_BUSY",
  /** 409: another import of this HAY is being read right now by someone this caller cannot see. */
  inProgress: "ISELL_IMPORT_IN_PROGRESS",
  /** 409: the import is not waiting for a review any more. */
  notOpen: "ISELL_IMPORT_NOT_OPEN",
  /** 400: the review choices do not settle every open problem. */
  stillOpen: "ISELL_IMPORT_STILL_OPEN",
} as const;

/** Numbers and facts about the import, with no personal data (safe in the list and the activity log). */
export interface IsellImportSnapshot {
  reference: string;
  isellBookingId: string;
  bookedOn: string;
  departureDate: string;
  dueDate: string | null;
  bookingStatus: string;
  totalCostPence: number | null;
  profitPence: number | null;
  adults: number;
  children: number;
  infants: number;
  elementKinds: string[];
  receiptCount: number;
  holidayKind: IsellHolidayKind | null;
}

export type IsellHolidayKind = "package" | "hotel-only" | "flight-only" | "cruise" | "hot-tub";

export interface IsellImportProblemView {
  code: IsellImportCode;
  message: string;
}

export interface IsellImportView {
  id: string;
  hayRef: string;
  status: IsellImportStatus;
  problems: IsellImportProblemView[];
  /** The agent who typed the HAY. */
  requestedBy: { id: string | null; name: string | null };
  bookingId: string | null;
  clientId: string | null;
  createdAt: string;
  updatedAt: string;
  /** When the check-screen data is deleted (needs_review only). */
  reviewExpiresAt: string | null;
  snapshot: IsellImportSnapshot | null;
}

/** The detail view: the import plus (while it waits for a check) the data the check screen shows. */
export interface IsellImportDetail extends IsellImportView {
  review: IsellImportReview | null;
}

export interface IsellImportClientCandidate {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

export interface IsellImportReviewPassenger {
  title: string | null;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  type: IsellPassengerType;
  lead: boolean;
}

/** What the check screen shows. Holds personal data: only returned to staff who may open the import. */
export interface IsellImportReview {
  summary: {
    reference: string;
    bookedOn: string;
    departureDate: string;
    dueDate: string | null;
    totalCostPence: number | null;
    profitPence: number | null;
    holidayKind: IsellHolidayKind | null;
  };
  lead: { title: string | null; firstName: string; lastName: string; email: string | null; phone: string | null } | null;
  passengers: IsellImportReviewPassenger[];
  clientCandidates: IsellImportClientCandidate[];
  /** What iSell calls things that Travana could not match, so the form can show them next to the pickers. */
  unmatched: { tourOperator: string | null; hotel: string | null; boardBasis: string | null; airports: string[] };
  /** Text of the elements Travana could not read or that the AI read (no passenger data). */
  elementNotes: { kind: "unread" | "ai"; text: string }[];
}

/** The staff's answers on the check screen. Only the fields the open problems ask for are needed. */
export interface IsellImportResolveInput {
  /** An existing client (must be one the caller can see), or null/absent with createClient true for a new one. */
  clientId?: string | null;
  createClient?: boolean;
  /** The passenger (index in the review list) who leads, when iSell marks none. */
  leadIndex?: number;
  leadPhone?: string;
  /** When iSell shows a lead with a missing name part. */
  leadFirstName?: string;
  leadLastName?: string;
  supplierRef?: string;
  holidayTypeId?: string;
  /** The lodge (hot tub break), when more than one fits or none was found. */
  lodgeId?: string;
  tourOperatorId?: string;
  accommodationId?: string;
  boardBasisId?: string;
  /** IATA code -> airport id, for each airport listed under `unmatched.airports`. */
  airportIds?: Record<string, string>;
  /** One age per child passenger without a date of birth, in list order. */
  childAges?: number[];
  /** "I have checked the parts Travana could not read or the AI read." */
  confirmElements?: boolean;
}
