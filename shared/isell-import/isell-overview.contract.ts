// What Travana's own iSell reader reads from the Overview page of ONE booking, for "New booking from HAY". Money is whole
// pence, dates are ISO (YYYY-MM-DD) and date-times are ISO local times (YYYY-MM-DDTHH:MM, iSell shows local airport time).
// This holds personal data (passenger names, dates of birth, phones, emails): it is never logged, never sent to a client
// before staff are allowed to see it, and only kept (encrypted) for the 7-day review hold.

export type IsellPassengerType = "adult" | "child" | "infant";

export interface IsellOverviewPassenger {
  title: string | null;
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD, or null when iSell shows none. */
  dateOfBirth: string | null;
  type: IsellPassengerType;
  lead: boolean;
  telephone: string | null;
  mobile: string | null;
  email: string | null;
}

export interface IsellOverviewFinancials {
  holidayPrice: number | null;
  supplements: number | null;
  totalCost: number | null;
  totalDue: number | null;
  dueToSuppliers: number | null;
  vat: number | null;
  totalPaid: number | null;
  outstanding: number | null;
  profit: number | null;
  refund: number | null;
}

export interface IsellOverviewFlight {
  flightNumber: string | null;
  /** IATA code of the airport shown as "City (IATA)". */
  departureAirport: string | null;
  departureDateTime: string | null;
  arrivalAirport: string | null;
  arrivalDateTime: string | null;
}

export const ISELL_ELEMENT_KINDS = ["accommodation", "cruise", "flight", "transfer", "other", "unknown"] as const;
export type IsellElementKind = (typeof ISELL_ELEMENT_KINDS)[number];

/** The cruise part of an element labelled "Cruise" (ports are free text as iSell shows them; dates are ISO). */
export interface IsellOverviewCruise {
  /** "7 Night Spain & Morocco Cruise" (the text before "on the ship"). */
  name: string;
  nights: number | null;
  ship: string | null;
  embarkationPort: string | null;
  /** Null when iSell's text could not be read: the cruise is still a cruise, its dates are left for the staff. */
  embarkationDate: string | null;
  disembarkationPort: string | null;
  disembarkationDate: string | null;
  cabinNumber: string | null;
  cabinType: string | null;
  cabinGrade: string | null;
  cabinDescription: string | null;
  bedding: string | null;
  /** "Day N" rows: the port, or "Cruising". */
  itinerary: Array<{ day: number; text: string }>;
}

/** One portfolio element the parser understood. */
export interface IsellOverviewElement {
  kind: Exclude<IsellElementKind, "unknown">;
  /** The element's type as iSell shows it (e.g. "Package"), free text. */
  typeLabel: string | null;
  /** The element's name link as iSell shows it, free text. */
  title: string | null;
  supplier: string | null;
  /** The booking reference column. */
  supplierReference: string | null;
  operatorReference: string | null;
  pax: number | null;
  nettPence: number | null;
  grossPence: number | null;
  /** The "From" date of the element. */
  fromDate: string | null;
  hotelName: string | null;
  resort: string | null;
  nights: number | null;
  roomType: string | null;
  boardBasis: string | null;
  transfersIncluded: boolean | null;
  description: string | null;
  flights: IsellOverviewFlight[];
  /** A hotel's "Checkin" / "Checkout" (YYYY-MM-DDTHH:MM). Absent on older pages and on other element kinds. */
  checkIn?: string | null;
  checkOut?: string | null;
  /** A hotel's printed address (the hotel's own, not a passenger's), used only to place a hotel that is not in the catalogue. */
  address?: string | null;
  /** Set when kind is "cruise". */
  cruise?: IsellOverviewCruise | null;
  /** True when the AI fallback produced this element (it always goes to the check screen). */
  fromAi?: boolean;
}

/** An element block the parser could not read. `text` has passenger names, dates of birth, phones and emails removed. */
export interface IsellOverviewUnknownElement {
  kind: "unknown";
  text: string;
}

export type IsellOverviewAnyElement = IsellOverviewElement | IsellOverviewUnknownElement;

export interface IsellOverview {
  reference: string;
  bookedOn: string;
  departureDate: string;
  bookingStatus: string;
  dueDate: string | null;
  balanceDuePence: number;
  tradingName: string;
  branch: string;
  financials: IsellOverviewFinancials;
  passengers: IsellOverviewPassenger[];
  elements: IsellOverviewAnyElement[];
}
