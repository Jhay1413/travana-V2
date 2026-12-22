// "Fill from iSell" in the booking form: staff type a HAY, Travana reads the booking from iSell and returns the values for the
// booking form (the form's own field names). Nothing is written. No passenger names, dates of birth or contact details travel
// here: only the counts and the children's ages the form itself holds. Shared by the server and the client.

import type { IsellImportProblemCode } from "./isell-import.contract";
import type { PendingCatalogueEntry } from "./isell-pending-catalogue.contract";

/** One flight leg as the booking form stores it (dates YYYY-MM-DD, times HH:MM, airport ids from Travana's catalogue). */
export interface IsellPreviewFlightLeg {
  departAirportId: string;
  departAirport: string;
  arriveAirportId: string;
  arriveAirport: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  flightNumber: string;
}

/** One transfer row of the form's Extras (iSell's included transfers). */
export interface IsellPreviewTransfer {
  bookingRef: string;
  note: string;
  isIncludedInPackage: true;
}

/** One row of the form's Extras > Accommodation (a hotel stay around a cruise, or another hotel). Included in the package, no price of its own. */
export interface IsellPreviewExtraAccommodation {
  bookingRef: string;
  tourOperatorId: string;
  accommodationId: string;
  boardBasisId: string;
  roomType: string;
  checkInDate: string;
  checkInTime: string;
  noOfNights: number;
  cost: 0;
  commission: 0;
  isIncludedInPackage: true;
  /** "pre" / "post": the cruise stay rows the form's own hook manages. */
  cruiseStay?: "pre" | "post";
}

/**
 * Booking form values iSell can fill. A key is present only when iSell has something for it; a value Travana could not match
 * (operator, hotel, board, airport) is left as "" and listed in `unresolved` instead. Money is in pounds (the form's unit).
 */
export interface IsellPreviewForm {
  haysRef: string;
  supplierRef?: string;
  /** Holiday type id (the form's "packageType"). */
  packageType?: string;
  tourOperatorId?: string;
  travelDate: string;
  nights?: number;
  passengersAdults?: number;
  passengersChildren?: number;
  passengersInfants?: number;
  childAges?: number[];
  /** Catalogue location of the matched hotel (or of the one resort named exactly like iSell's): the form's pickers cascade from it. */
  country?: string;
  destination?: string;
  resort?: string;
  /** Hot tub break: the catalogue lodge and its park (the form's Lodge section). */
  parkId?: string;
  lodgeId?: string;
  accommodationId?: string;
  boardBasisId?: string;
  roomType?: string;
  checkInDate?: string;
  outboundDepartAirportId?: string;
  outboundArriveAirportId?: string;
  outboundDepartDate?: string;
  outboundDepartTime?: string;
  outboundArriveDate?: string;
  outboundArriveTime?: string;
  outboundFlightNumber?: string;
  outboundConnectingLegs?: IsellPreviewFlightLeg[];
  inboundDepartAirportId?: string;
  inboundArriveAirportId?: string;
  inboundDepartDate?: string;
  inboundDepartTime?: string;
  inboundArriveDate?: string;
  inboundArriveTime?: string;
  inboundFlightNumber?: string;
  inboundConnectingLegs?: IsellPreviewFlightLeg[];
  /** iSell Total Cost. */
  price?: number;
  /** iSell Profit. */
  commission?: number;
  discount: number;
  serviceCharge: number;
  /** Rows for the form's Extras > Transfers (transfers iSell shows as included). */
  transfers?: IsellPreviewTransfer[];
  // Cruise package (the form's Cruise section).
  cruiseTitle?: string;
  cruiseLine?: string;
  shipName?: string;
  /** The embarkation date. */
  cruiseDate?: string;
  cabinType?: string;
  cabinNumber?: string;
  embarkation?: string;
  debarkation?: string;
  /** True when the booking has no flights. */
  cruiseOnly?: boolean;
  preCruiseStay?: number;
  postCruiseStay?: number;
  cruiseItinerary?: Array<{ day: number; description: string; subDescription: string }>;
  /** Hotel stays around the cruise (pre, post) and any other hotel of a cruise booking. */
  extraAccommodations?: IsellPreviewExtraAccommodation[];
}

export type IsellPreviewFormKey = keyof IsellPreviewForm;

/** Something iSell shows that Travana could not match: the form highlights `field` for the staff to pick. */
export interface IsellPreviewUnresolved {
  /** The booking form field to highlight (a key of the form, or "elements" for parts that could not be read). */
  field: IsellPreviewFormKey | "elements";
  /** What iSell shows (an operator, hotel, board basis or airport code; never personal data). */
  isellValue: string | null;
  problemCode: IsellImportProblemCode;
  message: string;
}

export interface IsellPreviewExtraRowSupplier {
  bookingRef: string;
  checkInDate: string;
  /** The supplier as iSell shows it. */
  supplierText: string;
  /** The operator Travana filled for the row ("" = unresolved). */
  operatorId: string;
}

export interface IsellImportPreview {
  hayRef: string;
  isellBookingId: string;
  /** iSell's own booking status text (a cancelled booking is refused before this). */
  status: string;
  /** Null, or where the HAY already is: a link only when the caller can open that booking. */
  alreadyInTravana: { bookingId?: string; shopName?: string } | null;
  /** The main supplier as iSell shows it (for "remember this operator"); null when none. */
  isellSupplier: string | null;
  form: IsellPreviewForm;
  unresolved: IsellPreviewUnresolved[];
  /** For a cruise: each hotel stay row's iSell supplier, so a pick on that row can be remembered after saving (matched by booking ref and check-in). */
  extraRowSuppliers: IsellPreviewExtraRowSupplier[];
  /** Resorts and hotels that will be added to the catalogue when the booking is saved (the form holds "new:<token>" for them). */
  pendingCatalogue: PendingCatalogueEntry[];
  notes: string[];
}

/** Whether "Fill from iSell" may be offered: hidden when iSell is off for the agency, disabled (with the reason) when not ready. */
export interface IsellImportAvailability {
  visible: boolean;
  block: { code: string; message: string } | null;
}

export const ISELL_PREVIEW_PAYMENTS_NOTE = "Payments will be added from iSell after you save.";
