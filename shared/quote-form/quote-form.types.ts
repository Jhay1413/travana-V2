// Pure TypeScript shapes of the quote form and of the create-quote request, shared by the client form and the server (the
// community "Add to social posts" copy builds the same payload). The client's zod schema must stay assignable both ways
// (asserted in client/src/features/quote/types/quote-form.types.ts).

export interface FlightLegValues {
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

interface ExtraCommon {
  bookingRef: string;
  tourOperatorId: string;
  cost: number;
  commission: number;
  isIncludedInPackage: boolean;
  /** Client-only: true once the agent typed this extra commission by hand. */
  commissionManual?: boolean;
}

export interface TransferValues extends ExtraCommon {
  pickUpLocation: string;
  dropOffLocation: string;
  pickUpDate: string;
  pickUpTime: string;
  dropOffDate: string;
  dropOffTime: string;
  note: string;
}

export interface CarHireValues extends ExtraCommon {
  pickUpLocation: string;
  dropOffLocation: string;
  pickUpDate: string;
  pickUpTime: string;
  dropOffDate: string;
  dropOffTime: string;
  noOfDays: number;
  driverAge: number;
}

export interface AttractionTicketValues extends ExtraCommon {
  ticketType: string;
  dateOfVisit: string;
  numberOfTickets: number;
}

export interface LoungePassValues extends ExtraCommon {
  airportId: string;
  terminal: string;
  dateOfUsage: string;
  note: string;
}

export interface AirportParkingValues extends ExtraCommon {
  airportId: string;
  parkingType: string;
  parkingDate: string;
  carMake: string;
  carModel: string;
  colour: string;
  carRegNumber: string;
  duration: string;
}

export interface ExtraAccommodationValues extends ExtraCommon {
  accommodationId: string;
  boardBasisId: string;
  roomType: string;
  checkInDate: string;
  checkInTime: string;
  noOfNights: number;
  /** Marks rows auto-created from pre/post-cruise stay. */
  cruiseStay?: "pre" | "post";
}

export interface CruiseItineraryDayValues {
  day: number;
  description: string;
  subDescription: string;
}

export interface QuoteFormValues {
  packageType: string;
  quoteTitle: string;
  quoteLink: string;
  leadSource: string;
  status: string;
  tourOperatorId: string;

  travelDate: string;
  nights: number;
  passengersAdults: number;
  passengersChildren: number;
  passengersInfants: number;
  childAges: number[];
  transferType: string;
  preBookedSeats: string;
  flightMeals: string;

  country: string;
  destination: string;
  resort: string;
  accommodationId: string;
  boardBasisId: string;
  checkInDate: string;
  checkInTime: string;
  roomType: string;
  starRating: string;
  flightExtra: boolean;

  outboundDepartAirportId: string;
  outboundArriveAirportId: string;
  outboundDepartDate: string;
  outboundDepartTime: string;
  outboundArriveDate: string;
  outboundArriveTime: string;
  outboundFlightNumber: string;
  outboundConnectingLegs: FlightLegValues[];

  inboundDepartAirportId: string;
  inboundArriveAirportId: string;
  inboundDepartDate: string;
  inboundDepartTime: string;
  inboundArriveDate: string;
  inboundArriveTime: string;
  inboundFlightNumber: string;
  inboundConnectingLegs: FlightLegValues[];

  lodgeId: string;
  parkId: string;
  pets: number;

  cruiseTitle: string;
  cruiseLine: string;
  shipName: string;
  cruiseDate: string;
  cabinType: string;
  cabinNumber: string;
  embarkation: string;
  debarkation: string;
  cruiseExtras: string;
  cruiseOnly: boolean;
  preCruiseStay: number;
  postCruiseStay: number;
  cruiseItinerary: CruiseItineraryDayValues[];

  price: number;
  commission: number;
  discount: number;
  serviceCharge: number;
  pricePerPerson: number;

  transfers: TransferValues[];
  carHires: CarHireValues[];
  attractionTickets: AttractionTicketValues[];
  loungePasses: LoungePassValues[];
  airportParkings: AirportParkingValues[];
  extraAccommodations: ExtraAccommodationValues[];
  tags: string[];
  is_test: boolean;
  not_for_social: boolean;
}

/** The create-quote request body (the client's CreateQuoteData). */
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
